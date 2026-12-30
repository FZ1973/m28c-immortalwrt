'use strict';
'require view';
'require form';
'require fs';
'require ui';
'require poll';

const DEFAULT_CURVE = '45:0 50:90 58:140 68:200 78:255';

function fmtPwm(pwm) {
	if (pwm === null || pwm === undefined)
		return '--';
	return String(pwm) + ' / 255 (' + Math.round(pwm * 100 / 255) + '%)';
}

function fmtCurve(curve) {
	if (!curve)
		return '--';
	return String(curve).trim().split(/\s+/).map(function(x) {
		const a = x.split(':');
		return a[0] + '℃→' + Math.round(Number(a[1]) * 100 / 255) + '%';
	}).join(' · ');
}

let lastManual = undefined;

function updateFanStatus() {
	const box = document.getElementById('m28c-fan-status');
	if (!box)
		return Promise.resolve();

	return fs.exec_direct('/usr/bin/m28c-fanctl', [ 'status' ], 'json').then(function(res) {
		const manualVal = (res.manual !== null && res.manual !== undefined) ? res.manual : null;
		if (manualVal !== lastManual) {
			lastManual = manualVal;
			const modeSel = document.getElementById('m28c-fan-mode');
			const slider = document.getElementById('m28c-fan-pwm');
			const sliderVal = document.getElementById('m28c-fan-pwm-val');
			if (modeSel && slider && sliderVal) {
				modeSel.value = (manualVal !== null) ? 'manual' : 'auto';
				slider.disabled = (manualVal === null);
				if (manualVal !== null) {
					slider.value = String(manualVal);
					sliderVal.textContent = manualVal + ' / 255';
				}
			}
		}

		let mode = _('Kernel thermal');
		if (res.manual !== null && res.manual !== undefined)
			mode = _('Manual override');
		else if (res.running)
			mode = _('Automatic 5-stage curve');

		const curve = res.curve || DEFAULT_CURVE;
		const rows = [
			[ _('Temperature'), (res.temp !== null && res.temp !== undefined) ? res.temp + ' °C' : '--' ],
			[ _('Current stage'), res.stage ? (res.stage + ' / 5') : '--' ],
			[ _('Fan PWM'), fmtPwm(res.pwm) ],
			[ _('Control mode'), mode ],
			[ _('Temperature curve'), fmtCurve(curve) ],
			[ _('Service'), res.running ? _('Running') : (res.enabled === '0' ? _('Disabled (kernel controls fan)') : _('Stopped')) ],
			[ _('Kernel thermal policy'), res.policy || '--' ],
			[ _('PWM node'), res.pwm_path || _('not detected') ]
		];

		box.innerHTML = '';
		rows.forEach(function(r) {
			box.appendChild(E('div', {
				class: 'cbi-rowstyle-1',
				style: 'display:flex;justify-content:space-between;padding:4px 8px;gap:12px'
			}, [ E('span', {}, r[0]), E('strong', {}, r[1]) ]));
		});

		return res;
	}).catch(function(e) {
		box.textContent = _('Status unavailable: ') + String(e);
	});
}

let fanPollRegistered = false;

return view.extend({
	render: function() {
		let m, s, o;

		const statusBox = E('div', { class: 'cbi-section' }, [
			E('h3', {}, _('Live Status')),
			E('div', { id: 'm28c-fan-status' }, _('Loading...'))
		]);

		const modeSel = E('select', { id: 'm28c-fan-mode', class: 'cbi-input-select' }, [
			E('option', { value: 'auto' }, _('Automatic (temperature curve)')),
			E('option', { value: 'manual' }, _('Manual PWM'))
		]);

		const slider = E('input', {
			id: 'm28c-fan-pwm',
			type: 'range',
			min: '0',
			max: '255',
			value: '128',
			disabled: 'disabled',
			style: 'width:220px;vertical-align:middle;margin-left:8px'
		});

		const sliderVal = E('span', { id: 'm28c-fan-pwm-val', style: 'margin-left:8px' }, '128 / 255');
		slider.addEventListener('input', function() {
			sliderVal.textContent = slider.value + ' / 255';
		});
		modeSel.addEventListener('change', function() {
			slider.disabled = (modeSel.value !== 'manual');
		});

		const applyBtn = E('button', { class: 'btn cbi-button cbi-button-apply' }, _('Apply'));
		applyBtn.addEventListener('click', function() {
			const args = (modeSel.value === 'manual')
				? [ 'set_manual', String(slider.value) ]
				: [ 'set_auto' ];

			fs.exec_direct('/usr/bin/m28c-fanctl', args, 'json').then(function(res) {
				if (res && res.ok === false) {
					ui.addNotification(null, E('p', _('Failed to apply: ') + (res.error || 'unknown')), 'error');
				} else {
					ui.addNotification(null, E('p', _('Fan control updated')), 'info');
				}
				updateFanStatus();
			}).catch(function(e) {
				ui.addNotification(null, E('p', _('Failed to apply: ') + String(e)), 'error');
			});
		});

		const manualBox = E('div', { class: 'cbi-section' }, [
			E('h3', {}, _('Manual Fan Speed')),
			E('div', { style: 'display:flex;align-items:center;flex-wrap:wrap;gap:8px' }, [
				modeSel,
				slider,
				sliderVal,
				applyBtn
			]),
			E('div', { class: 'cbi-helpbelow' },
				_('Manual override requires scripted fan control to be enabled. Switching to Automatic resumes the temperature curve.'))
		]);

		m = new form.Map('m28c-fan', _('M28C Fan Control'),
			_('Control the PWM fan on MangoPi M28C with a five-stage temperature curve or a fixed manual speed.'));

		s = m.section(form.NamedSection, 'general', 'fan', _('Five-Stage Temperature Curve'));

		o = s.option(form.Flag, 'enabled', _('Enable scripted fan control'));
		o.default = '1';
		o.rmempty = false;
		o.description = _('Disable to fall back to the kernel pwm-fan thermal governor (45/55/65/75°C).');

		o = s.option(form.Value, 'interval', _('Polling interval (seconds)'));
		o.datatype = 'uinteger(1,60)';
		o.default = '10';
		o.depends({ enabled: '1' });

		o = s.option(form.Value, 'curve', _('Curve (5 points: tempC:pwm)'));
		o.default = DEFAULT_CURVE;
		o.rmempty = false;
		o.placeholder = DEFAULT_CURVE;
		o.depends({ enabled: '1' });
		o.description = _('Exactly five "temperature:pwm" pairs separated by spaces, e.g. 45:0 50:90 58:140 68:200 78:255. Temperatures must increase and PWM values must not decrease (0-255). Between two points the speed changes linearly; below the first point the first PWM applies; above the last point the last PWM applies. A 2°C downward hysteresis prevents fan hunting.');

		o = s.option(form.Value, 'pwm_path', _('PWM node override'));
		o.optional = true;
		o.placeholder = _('auto-detect');
		o.depends({ enabled: '1' });
		o.description = _('Leave empty to auto-detect the writable hwmon pwm1 node.');

		if (!fanPollRegistered) {
			poll.add(updateFanStatus, 3);
			fanPollRegistered = true;
		}

		return E('div', {}, [ statusBox, manualBox, m.render() ]);
	}
});
