(function () {
  const sidebar = document.getElementById("sidebar");
  if (!sidebar) return;

  const wrapper = sidebar.closest(".wrapper");
  const backdrop = document.querySelector("[data-sidebar-backdrop]");
  const storageKey = "sidebarNavigationCollapsed";
  const desktopQuery = window.matchMedia("(min-width: 992px)");
  const sidebarToggles = document.querySelectorAll(
    "[data-sidebar-rail-toggle], [data-mobile-sidebar-toggle]"
  );
  const mobileToggle = document.querySelector("[data-mobile-sidebar-toggle]");

  const syncNavigationLayout = function () {
    const collapsed = sidebar.classList.contains("collapsed");
    const desktopCollapsed = desktopQuery.matches && collapsed;
    const mobileOpen = !desktopQuery.matches && collapsed;

    wrapper?.classList.toggle("sidebar-rail-collapsed", desktopCollapsed);
    document.documentElement.classList.toggle("sidebar-drawer-open", mobileOpen);
    document.body.classList.toggle("sidebar-drawer-open", mobileOpen);
    backdrop?.setAttribute("aria-hidden", String(!mobileOpen));
    if (document.body.classList.contains("popup-pre-page")) {
      document.body.classList.toggle("popup-pre-sidebar-open", desktopQuery.matches ? !collapsed : mobileOpen);
    }
    sidebarToggles.forEach(function (toggle) {
      const label = desktopQuery.matches
        ? desktopCollapsed
          ? "Expand navigation"
          : "Collapse navigation"
        : mobileOpen
          ? "Close navigation"
          : "Open navigation";

      toggle.title = window.AppI18n?.t?.(label) || label;
      toggle.setAttribute("aria-label", toggle.title);
      toggle.setAttribute("aria-expanded", String(desktopQuery.matches ? !desktopCollapsed : mobileOpen));
    });
  };

  const persistDesktopState = function () {
    if (!desktopQuery.matches) return;
    try {
      localStorage.setItem(storageKey, String(sidebar.classList.contains("collapsed")));
    } catch (error) {
      // Sidebar navigation remains usable when storage is unavailable.
    }
  };

  const restoreState = function () {
    if (!desktopQuery.matches) {
      sidebar.classList.remove("collapsed");
    } else {
      try {
        sidebar.classList.toggle("collapsed", localStorage.getItem(storageKey) === "true");
      } catch (error) {
        sidebar.classList.remove("collapsed");
      }
    }
    syncNavigationLayout();
  };

  const closeMobileDrawer = function () {
    if (desktopQuery.matches || !sidebar.classList.contains("collapsed")) return;
    sidebar.classList.remove("collapsed");
    mobileToggle?.focus({ preventScroll: true });
  };

  const initialize = function () {
    sidebarToggles.forEach(function (toggle) {
      toggle.addEventListener("click", function () {
        sidebar.classList.toggle("collapsed");
        persistDesktopState();
        if (!desktopQuery.matches) {
          if (sidebar.classList.contains("collapsed")) {
            sidebarToggles[0]?.focus({ preventScroll: true });
          } else {
            mobileToggle?.focus({ preventScroll: true });
          }
        }
      });
    });

    backdrop?.addEventListener("click", closeMobileDrawer);

    sidebar.addEventListener("click", function (event) {
      if (desktopQuery.matches || !sidebar.classList.contains("collapsed")) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!link || link.classList.contains("has-submenu")) return;
      if (link.getAttribute("href").startsWith("javascript:")) return;
      closeMobileDrawer();
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") closeMobileDrawer();
    });

    document.querySelectorAll(".js-sidebar-toggle").forEach(function (toggle) {
      toggle.addEventListener("click", function () {
        window.setTimeout(persistDesktopState, 0);
      });
    });

    desktopQuery.addEventListener?.("change", restoreState);
    window.addEventListener("app-language-change", syncNavigationLayout);
    syncNavigationLayout();
  };

  restoreState();
  // Presentation mode and the bundled toggle also change the sidebar class.
  new MutationObserver(syncNavigationLayout).observe(sidebar, {
    attributes: true,
    attributeFilter: ["class"]
  });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }
})();
