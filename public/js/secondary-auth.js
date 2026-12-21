/**
 * Secondary Authentication Handler
 * Manages password prompts for sensitive features
 */

class SecondaryAuthManager {
    constructor() {
        this.modal = null;
        this.currentUrl = null;
        this.isAuthenticating = false;
        this.init();
    }

    init() {
        // Create modal HTML and inject it into the page
        this.createModal();
        
        // Set up event listeners
        this.setupEventListeners();
        
        // Intercept links to features that require secondary authentication.
        this.interceptProtectedLinks();
    }

    createModal() {
        const modalHTML = `
            <div id="secondaryAuthModal" class="secondary-auth-modal">
                <div class="secondary-auth-content">
                    <div class="secondary-auth-header">
                        <h3>Security Verification</h3>
                        <button type="button" class="secondary-auth-close" aria-label="Close">&times;</button>
                    </div>
                    <div class="secondary-auth-body">
                        <p class="secondary-auth-message">
                            This feature requires additional authentication. Please enter your secondary password to continue.
                        </p>
                        <div class="secondary-auth-error" id="secondaryAuthError"></div>
                        <form id="secondaryAuthForm">
                            <div class="secondary-auth-form-group">
                                <label for="secondaryPassword">Password</label>
                                <input 
                                    type="password" 
                                    id="secondaryPassword" 
                                    name="password" 
                                    placeholder="Enter your password"
                                    autocomplete="off"
                                    required
                                />
                            </div>
                        </form>
                    </div>
                    <div class="secondary-auth-footer">
                        <button type="button" class="secondary-auth-btn secondary-auth-btn-cancel">Cancel</button>
                        <button type="submit" form="secondaryAuthForm" class="secondary-auth-btn secondary-auth-btn-submit">
                            Verify
                        </button>
                    </div>
                </div>
            </div>
        `;
        
        document.body.insertAdjacentHTML('beforeend', modalHTML);
        this.modal = document.getElementById('secondaryAuthModal');
    }

    setupEventListeners() {
        const form = document.getElementById('secondaryAuthForm');
        const closeBtn = this.modal.querySelector('.secondary-auth-close');
        const cancelBtn = this.modal.querySelector('.secondary-auth-btn-cancel');
        const passwordInput = document.getElementById('secondaryPassword');

        // Form submission
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            this.verifyPassword();
        });

        // Close button
        closeBtn.addEventListener('click', () => this.closeModal());
        cancelBtn.addEventListener('click', () => this.closeModal());

        // Click outside modal to close
        this.modal.addEventListener('click', (e) => {
            if (e.target === this.modal) {
                this.closeModal();
            }
        });

        // Clear error when typing
        passwordInput.addEventListener('input', () => {
            this.hideError();
        });

        // ESC key to close
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.modal.classList.contains('active')) {
                this.closeModal();
            }
        });
    }

    interceptProtectedLinks() {
        // Only links explicitly marked as requiring secondary authentication should be intercepted.
        document.addEventListener('click', (e) => {
            const link = e.target.closest('a[data-requires-secondary-auth]');
            
            if (link) {
                e.preventDefault();
                this.currentUrl = link.href;
                this.checkAuthAndProceed();
            }
        });
    }

    async checkAuthAndProceed() {
        try {
            // First check if already authenticated
            const response = await fetch('/account/check-secondary-auth');
            const data = await response.json();

            if (data.authenticated) {
                // Already authenticated, proceed directly
                window.location.href = this.currentUrl;
            } else {
                // Need authentication, show modal
                this.openModal();
            }
        } catch (error) {
            console.error('Error checking secondary auth:', error);
            this.showError('Failed to verify authentication status');
        }
    }

    async verifyPassword() {
        if (this.isAuthenticating) return;

        const passwordInput = document.getElementById('secondaryPassword');
        const submitBtn = this.modal.querySelector('.secondary-auth-btn-submit');
        const password = passwordInput.value.trim();

        if (!password) {
            this.showError('Please enter your password');
            return;
        }

        this.isAuthenticating = true;
        this.hideError();
        
        // Show loading state
        const originalText = submitBtn.innerHTML;
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span class="secondary-auth-loading"></span>Verifying...';

        try {
            const response = await fetch('/account/verify-secondary-password', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ password })
            });

            const data = await response.json();

            if (response.ok && data.success) {
                // Authentication successful
                // Preserve redirect URL before closing modal (closeModal clears it)
                const redirectUrl = this.currentUrl || '/';
                this.closeModal();
                passwordInput.value = '';

                // Redirect to the CMS page
                window.location.href = redirectUrl;
            } else {
                // Authentication failed
                this.showError(data.message || 'Authentication failed');
                passwordInput.value = '';
                passwordInput.focus();
            }
        } catch (error) {
            console.error('Error verifying password:', error);
            this.showError('Network error. Please try again.');
        } finally {
            this.isAuthenticating = false;
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalText;
        }
    }

    openModal() {
        this.modal.classList.add('active');
        document.getElementById('secondaryPassword').focus();
        this.hideError();
    }

    closeModal() {
        this.modal.classList.remove('active');
        document.getElementById('secondaryPassword').value = '';
        this.hideError();
        this.currentUrl = null;
    }

    showError(message) {
        const errorDiv = document.getElementById('secondaryAuthError');
        errorDiv.textContent = message;
        errorDiv.classList.add('active');
    }

    hideError() {
        const errorDiv = document.getElementById('secondaryAuthError');
        errorDiv.classList.remove('active');
    }
}

// Initialize when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        new SecondaryAuthManager();
    });
} else {
    new SecondaryAuthManager();
}
