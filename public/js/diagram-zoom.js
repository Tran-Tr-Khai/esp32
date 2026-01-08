// Professional Diagram Zoom Controller
class DiagramZoom {
    constructor() {
        this.scale = 1;
        this.minScale = 0.5;
        this.maxScale = 5;
        this.scaleStep = 0.2;
        
        this.translateX = 0;
        this.translateY = 0;
        
        this.isDragging = false;
        this.startX = 0;
        this.startY = 0;
        
        // Support both HTML <img id="power-diagram-img"> and SVG <image id="power-diagram-img-svg"> cases
        this.img = document.getElementById('power-diagram-img') || document.getElementById('power-diagram-img-svg') || (document.querySelector('#power-diagram-svg image') || null);
        this.container = document.getElementById('diagram-container');
        this.wrapper = document.getElementById('diagram-wrapper');
        this.zoomDisplay = document.getElementById('zoom-level');
        
        this.init();
    }
    
    init() {
        // container/wrapper are required; img may be an HTML <img> or an SVG <image>
        if (!this.container || !this.wrapper) return;
        
        // Button controls
        document.getElementById('zoom-in')?.addEventListener('click', () => this.zoomIn());
        document.getElementById('zoom-out')?.addEventListener('click', () => this.zoomOut());
        document.getElementById('zoom-reset')?.addEventListener('click', () => this.reset());
        document.getElementById('zoom-fit')?.addEventListener('click', () => this.fitToScreen());
        
        // Mouse wheel zoom - DISABLED, only use for scrolling
        // this.wrapper.addEventListener('wheel', (e) => this.handleWheel(e), { passive: false });
        
        // Pan functionality
        this.wrapper.addEventListener('mousedown', (e) => this.startDrag(e));
        this.wrapper.addEventListener('mousemove', (e) => this.drag(e));
        this.wrapper.addEventListener('mouseup', () => this.endDrag());
        this.wrapper.addEventListener('mouseleave', () => this.endDrag());
        
        // Touch support for mobile
        this.wrapper.addEventListener('touchstart', (e) => this.handleTouchStart(e));
        this.wrapper.addEventListener('touchmove', (e) => this.handleTouchMove(e));
        this.wrapper.addEventListener('touchend', () => this.endDrag());
        
        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => this.handleKeyboard(e));
        
        // Prevent context menu on image (if present)
        if (this.img && this.img.addEventListener) {
            try { this.img.addEventListener('contextmenu', (e) => e.preventDefault()); } catch (e) {}
        }
        
        this.updateTransform();
    }
    
    zoomIn() {
        if (this.scale < this.maxScale) {
            this.scale += this.scaleStep;
            this.updateTransform();
        }
    }
    
    zoomOut() {
        if (this.scale > this.minScale) {
            this.scale -= this.scaleStep;
            this.updateTransform();
        }
    }
    
    reset() {
        this.scale = 1;
        this.translateX = 0;
        this.translateY = 0;
        this.wrapper.scrollLeft = 0;
        this.wrapper.scrollTop = 0;
        this.updateTransform();
    }
    
    fitToScreen() {
        const containerRect = this.wrapper.getBoundingClientRect();
        const imgRect = this.img.getBoundingClientRect();
        
        const scaleX = containerRect.width / this.img.naturalWidth;
        const scaleY = containerRect.height / this.img.naturalHeight;
        
        this.scale = Math.min(scaleX, scaleY) * 0.95; // 95% to add some padding
        this.translateX = 0;
        this.translateY = 0;
        this.updateTransform();
    }
    
    handleWheel(e) {
        e.preventDefault();
        
        // Get mouse position relative to image
        const rect = this.img.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        
        const delta = e.deltaY > 0 ? -this.scaleStep : this.scaleStep;
        const newScale = Math.max(this.minScale, Math.min(this.maxScale, this.scale + delta));
        
        if (newScale !== this.scale) {
            // Zoom towards mouse cursor
            const scaleChange = newScale / this.scale;
            this.translateX = x - (x - this.translateX) * scaleChange;
            this.translateY = y - (y - this.translateY) * scaleChange;
            this.scale = newScale;
            this.updateTransform();
        }
    }
    
    startDrag(e) {
        if (this.scale <= 1) return; // Only allow dragging when zoomed in
        
        this.isDragging = true;
        this.startX = e.clientX - this.translateX;
        this.startY = e.clientY - this.translateY;
        this.wrapper.style.cursor = 'grabbing';
    }
    
    drag(e) {
        if (!this.isDragging) return;
        
        e.preventDefault();
        this.translateX = e.clientX - this.startX;
        this.translateY = e.clientY - this.startY;
        this.updateTransform();
    }
    
    endDrag() {
        this.isDragging = false;
        this.wrapper.style.cursor = this.scale > 1 ? 'grab' : 'default';
    }
    
    handleTouchStart(e) {
        if (e.touches.length === 1) {
            const touch = e.touches[0];
            this.isDragging = true;
            this.startX = touch.clientX - this.translateX;
            this.startY = touch.clientY - this.translateY;
        }
    }
    
    handleTouchMove(e) {
        if (this.isDragging && e.touches.length === 1) {
            e.preventDefault();
            const touch = e.touches[0];
            this.translateX = touch.clientX - this.startX;
            this.translateY = touch.clientY - this.startY;
            this.updateTransform();
        }
    }
    
    handleKeyboard(e) {
        switch(e.key) {
            case '+':
            case '=':
                e.preventDefault();
                this.zoomIn();
                break;
            case '-':
            case '_':
                e.preventDefault();
                this.zoomOut();
                break;
            case '0':
                e.preventDefault();
                this.reset();
                break;
            case 'f':
            case 'F':
                e.preventDefault();
                this.fitToScreen();
                break;
        }
    }
    
    updateTransform() {
        // Apply transform to wrapper so image and sensor overlays scale together
        if (this.wrapper) {
            this.wrapper.style.transform = `scale(${this.scale}) translate(${this.translateX / this.scale}px, ${this.translateY / this.scale}px)`;
        } else {
            this.img.style.transform = `scale(${this.scale}) translate(${this.translateX / this.scale}px, ${this.translateY / this.scale}px)`;
        }
        
        // Update zoom display
        if (this.zoomDisplay) {
            this.zoomDisplay.textContent = `${Math.round(this.scale * 100)}%`;
        }
        
        // Update wrapper class for cursor
        if (this.scale > 1) {
            this.wrapper.classList.add('zoomed');
        } else {
            this.wrapper.classList.remove('zoomed');
        }
        
        // Update button states
        const zoomInBtn = document.getElementById('zoom-in');
        const zoomOutBtn = document.getElementById('zoom-out');
        
        if (zoomInBtn) zoomInBtn.disabled = this.scale >= this.maxScale;
        if (zoomOutBtn) zoomOutBtn.disabled = this.scale <= this.minScale;
    }
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    window.diagramZoom = new DiagramZoom();
});
