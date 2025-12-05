// Simple script to place water droplet markers on the water diagram.
// Each marker uses percentage coordinates so it scales with the diagram.
(function(){
    const markers = [
        { id: 'w1', x: 22, y: 32, label: 'W1' },
        { id: 'w2', x: 46, y: 22, label: 'W2' },
        { id: 'w3', x: 70, y: 36, label: 'W3' },
        { id: 'w4', x: 50, y: 60, label: 'W4' }
    ];

    function init() {
        const wrapper = document.getElementById('diagram-wrapper') || document.querySelector('.water-diagram-wrapper');
        if (!wrapper) return;

        // Ensure wrapper has relative positioning
        wrapper.classList.add('water-diagram-wrapper');

        markers.forEach(m => {
            const el = document.createElement('div');
            el.className = 'water-drop';
            el.id = m.id;
            el.style.left = m.x + '%';
            el.style.top = m.y + '%';
            const label = document.createElement('div');
            label.className = 'drop-label';
            label.textContent = m.label;
            el.appendChild(label);
            wrapper.appendChild(el);
        });

        // Keep marker positions correct if the diagram image resizes
        window.addEventListener('resize', () => {
            // markers use percentages so they stay in place; this hook remains for future adjustments
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
