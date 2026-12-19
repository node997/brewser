var me = document.currentScript;
log.push('current:' + (me && me.src.split('/').pop()) + ':' + (me && me.getAttribute('data-x')));
