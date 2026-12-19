// catch without a binding: Chrome 66+
try { JSON.parse('not json'); } catch { window.dynRan = true; }
log.push('dyn');
