/** UI.JS | Purpose: * Provides core UI utilities including modals, toasts, themes, loading states, */
import { state, elements } from './state.js';
import { THEME_PRESETS, ACCENT_COLORS, SYNTAX_THEMES } from './constants.js';
import { lightenColor } from './utils.js';
import { t } from './translations.js';
import { eventBus } from './event-bus.js';
import { applyMinimapState } from './minimap.js';
import { closeDialog, openDialog } from './dialog-manager.js';
import { constrainSidebarWidth } from './workspace-layout.js';
import {
  hideGlobalPending,
  notify,
  setControlPending,
  showGlobalPending,
} from './feedback-service.js';

const HA_VAR_MAPPING = {
    '--bg-primary': '--primary-background-color',
    '--bg-secondary': '--card-background-color',
    '--bg-tertiary': '--secondary-background-color',
    '--bg-hover': '--secondary-background-color', // often used for hover
    '--text-primary': '--primary-text-color',
    '--text-secondary': '--secondary-text-color',
    '--text-muted': '--disabled-text-color',
    '--border-color': '--divider-color',
    '--accent-color': '--accent-color',
    '--accent-hover': '--primary-color', // Fallback
    '--error-color': '--error-color',
    '--success-color': '--success-color',
    '--warning-color': '--warning-color',
    '--modal-bg': '--card-background-color',
    '--input-bg': '--primary-background-color'
};

let themeObserver = null;

function syncHaTheme() {
    try {
        const parentRoot = window.parent.document.documentElement;
        const localRoot = document.documentElement;
        const computed = getComputedStyle(parentRoot);

        for (const [localVar, haVar] of Object.entries(HA_VAR_MAPPING)) {
            const val = computed.getPropertyValue(haVar).trim();
            if (val) localRoot.style.setProperty(localVar, val);
        }
        
        // Try to detect dark mode from HA
        // If HA has 'dark' attribute on html tag
        const isHaDark = parentRoot.hasAttribute('dark');
        if (state.themePreset === 'auto') {
             state.theme = isHaDark ? 'dark' : 'light';
             document.body.setAttribute("data-theme", state.theme);
             // Update CodeMirror theme based on dark/light
             if (state.editor) {
                 const cmTheme = isHaDark ? "material-darker" : "default";
                 state.editor.setOption("theme", cmTheme);
                 localRoot.style.setProperty('--cm-theme', cmTheme);
             }
        }
    } catch (e) {
        // Fallback for standalone mode
    }
}

function startThemeObserver() {
    if (themeObserver) return;
    try {
        const parentRoot = window.parent.document.documentElement;
        themeObserver = new MutationObserver(() => syncHaTheme());
        themeObserver.observe(parentRoot, { attributes: true, attributeFilter: ['style', 'class', 'dark'] });
        // Initial sync
        syncHaTheme();
    } catch (e) {
        /*console.log*/ void("Theme Sync: Running in standalone mode (no parent access)");
    }
}

export function getEffectiveTheme() {
  if (state.theme === "auto") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return state.theme;
}

export function applyCustomSyntaxColors() {
    const styleId = "custom-syntax-colors";
    let styleEl = document.getElementById(styleId);
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }

    // Determine which color set to use
    let colors;
    const themeDef = SYNTAX_THEMES[state.syntaxTheme];
    if (themeDef && themeDef.colors) {
      colors = themeDef.colors;
    } else {
      colors = state.customColors || {};
    }

    let css = "";

    const addRule = (selector, color) => {
      if (color) {
        css += `.cm-s-material-darker ${selector}, .cm-s-default ${selector} { color: ${color} !important; }\n`;
      }
    };

    addRule(".cm-comment", colors.comment);
    addRule(".cm-keyword, .cm-ha-domain", colors.keyword);
    addRule(".cm-string", colors.string);
    addRule(".cm-number", colors.number);
    addRule(".cm-atom", colors.boolean);
    addRule(".cm-ha-key, .cm-property, .cm-attribute", colors.key);
    addRule(".cm-tag, .cm-ha-include-tag, .cm-ha-secret-tag, .cm-ha-env-tag, .cm-ha-input-tag", colors.tag);

    styleEl.textContent = css;

    // Refresh both editors to apply the new colors immediately
    if (state.primaryEditor) {
      state.primaryEditor.refresh();
    }
    if (state.secondaryEditor) {
      state.secondaryEditor.refresh();
    }
}

export function applyTheme() {
  const isAuto = state.themePreset === 'auto';
  
  if (isAuto) {
      startThemeObserver();
      state.theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? 'dark' : 'light';
  } else if (['native', 'light', 'solarizedLight'].includes(state.themePreset)) {
      state.theme = 'light';
  } else {
      state.theme = 'dark';
  }

  if (!isAuto && themeObserver) {
      try {
        themeObserver.disconnect();
        themeObserver = null;
      } catch(e) {}
  }

  const effectiveTheme = getEffectiveTheme();
  // If auto, pick base based on effective theme (dark/light)
  // If not auto, use the preset's definitions
  let preset;
  if (isAuto) {
      preset = effectiveTheme === 'dark' ? THEME_PRESETS.dark : THEME_PRESETS.light;
  } else {
      preset = THEME_PRESETS[state.themePreset] || THEME_PRESETS.dark;
  }
  
  const root = document.documentElement;
  const colors = preset.colors;
  
  let accentColor = colors.accentColor;
  let accentHover = colors.accentHover;
  if (state.accentColor) {
    accentColor = state.accentColor;
    accentHover = lightenColor(accentColor, 20);
  }
  
  // Apply base variables
  root.style.setProperty('--bg-primary', colors.bgPrimary);
  root.style.setProperty('--bg-secondary', colors.bgSecondary);
  root.style.setProperty('--bg-tertiary', colors.bgTertiary);
  root.style.setProperty('--bg-hover', colors.bgHover);
  root.style.setProperty('--bg-active', colors.bgActive);
  root.style.setProperty('--text-primary', colors.textPrimary);
  root.style.setProperty('--text-secondary', colors.textSecondary);
  root.style.setProperty('--text-muted', colors.textMuted);
  root.style.setProperty('--border-color', colors.borderColor);
  root.style.setProperty('--accent-color', accentColor);
  root.style.setProperty('--accent-hover', accentHover);
  root.style.setProperty('--success-color', colors.successColor);
  root.style.setProperty('--warning-color', colors.warningColor);
  root.style.setProperty('--error-color', colors.errorColor);
  root.style.setProperty('--icon-folder', colors.iconFolder);
  root.style.setProperty('--icon-yaml', colors.iconYaml);
  root.style.setProperty('--icon-json', colors.iconJson);
  root.style.setProperty('--icon-python', colors.iconPython);
  root.style.setProperty('--icon-js', colors.iconJs);
  root.style.setProperty('--icon-default', colors.iconDefault);
  root.style.setProperty('--modal-bg', colors.modalBg);
  root.style.setProperty('--input-bg', colors.inputBg);
  root.style.setProperty('--shadow-color', colors.shadowColor);
  root.style.setProperty('--cm-theme', colors.cmTheme);
  root.style.setProperty('--cm-gutter-bg', colors.bgGutter || colors.bgSecondary);
  
  const custom = state.customColors || {};
  root.style.setProperty('--cm-line-number-color', custom.lineNumberColor || colors.textMuted);
  root.style.setProperty('--cm-fold-color', custom.foldColor || colors.textMuted);
  
  document.body.setAttribute("data-theme", effectiveTheme);
  document.body.setAttribute("data-theme-preset", state.themePreset);

  // Apply Overrides if Auto
  if (isAuto) {
      syncHaTheme();
  }

  // Update CodeMirror theme
  if (state.editor) {
    // syncHaTheme might have updated this for auto, but for non-auto:
    if (!isAuto) {
        state.editor.setOption("theme", colors.cmTheme);
    }
  }

  updateThemeToggleDisplay();
}

function updateThemeToggleDisplay() {
    const themeIcons = { 
        native: "laptop_mac", light: "light_mode", dark: "dark_mode", auto: "brightness_auto",
        highContrast: "contrast", solarizedDark: "palette", solarizedLight: "palette",
        ocean: "water", dracula: "nightlight_round", glass: "blur_on", midnightBlue: "nightlight_round"
    };
    const themeLabels = { 
        native: "Native", light: "Light", dark: "Dark", auto: "Auto",
        highContrast: "Contrast", solarizedDark: "Solar Dark", solarizedLight: "Solar Light",
        ocean: "Ocean", dracula: "Dracula", glass: "Glass", midnightBlue: "Midnight Blue"
    };

    const displayKey = state.themePreset === 'auto' ? 'auto' : state.themePreset;

    if (elements.themeIcon) elements.themeIcon.textContent = themeIcons[displayKey] || "dark_mode";
    if (elements.themeLabel) elements.themeLabel.textContent = themeLabels[displayKey] || "Dark";

    elements.themeMenu?.querySelectorAll(".theme-menu-item").forEach(item => {
      const itemTheme = item.dataset.theme;
      const isActive = (state.themePreset === 'auto' && itemTheme === 'auto') || 
                       (state.themePreset !== 'auto' && itemTheme === state.themePreset);
      item.classList.toggle("active", isActive);
      item.setAttribute("aria-checked", String(isActive));
    });
}

export function showGlobalLoading(message = "Loading...") {
  showGlobalPending(message);
}

export function hideGlobalLoading() {
  hideGlobalPending();
}

export function showToast(message, type = "success", duration = 3000, action = null) {
  return notify(message, { type, duration, action });
}

// ============================================
// Modal Management
// ============================================

export let modalCallback = null;

export function activateSharedModal(options = {}) {
  return openDialog(elements.modalOverlay, options);
}

export function deactivateSharedModal(options = {}) {
  return closeDialog(elements.modalOverlay, options);
}

function preferredModalControl(preferInput = false) {
  if (preferInput && elements.modalInput?.style.display !== "none") return elements.modalInput;
  return elements.modalCancel?.style.display !== "none"
    ? elements.modalCancel
    : elements.modalConfirm;
}

function defaultModalBodyHtml() {
  return `
      <input type="text" class="modal-input" id="modal-input" placeholder="${t("modal.new_file_placeholder")}">
      <div class="modal-hint" id="modal-hint"></div>
  `;
}

export function resetModalToDefault() {
    const modalBody = document.getElementById("modal-body");
    const modalTitle = document.getElementById("modal-title");
    const modal = document.getElementById("modal");
    const modalFooter = document.querySelector(".modal-footer");

    document.getElementById("modal-extra-choice")?.remove();

    // Reset modal body to default
    if (modalBody) {
      modalBody.innerHTML = defaultModalBodyHtml();

      // Re-bind element references after HTML reset
      elements.modalInput = document.getElementById("modal-input");
      elements.modalHint = document.getElementById("modal-hint");

      // Re-attach event listener for Enter key
      if (elements.modalInput) {
        elements.modalInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            confirmModal();
          }
        });
      }
    }

    // Reset modal title
    if (modalTitle) {
      modalTitle.textContent = "Modal Title";
    }

    // Reset modal width
    if (modal) {
      modal.classList.remove("modal--full-workflow", "modal--tall-sheet", "modal--settings-workbench");
      modal.style.maxWidth = "";
      modal.style.width = "";
    }

    // Show modal footer
    if (modalFooter) {
      modalFooter.style.display = "";
    }

    // A replacement must settle the previous caller before taking ownership.
    if (modalCallback) {
      const previous = modalCallback;
      modalCallback = null;
      previous(null);
    }
}

export function showModal(options) {
    // Support both the previous positional-style call and new object-style
    const { 
        title, 
        message, 
        image, 
        placeholder, 
        inputPlaceholder, // support both names
        hint, 
        value = "", 
        inputValue, // support both names
        confirmText = t("modal.confirm_button"), 
        cancelText = t("modal.cancel_button"),
        isDanger = false,
        extraText = null,
        signal = null,
        danger = false // support both names
    } = options;

    if (signal?.aborted) return Promise.resolve(null);
    const useDanger = isDanger || danger;
    const usePlaceholder = placeholder || inputPlaceholder;
    const useValue = value || inputValue || "";

    // Ensure modal is in default state before showing
    resetModalToDefault();

    elements.modalTitle.textContent = title;
    elements.modalConfirm.textContent = confirmText;
    elements.modalCancel.textContent = cancelText || "";
    elements.modalConfirm.className = useDanger ? "modal-btn danger" : "modal-btn primary";
    elements.modalCancel.className = "modal-btn secondary";

    if (extraText) {
      const button = document.createElement("button");
      button.type = "button";
      button.id = "modal-extra-choice";
      button.className = "modal-btn danger";
      button.textContent = extraText;
      button.addEventListener("click", () => {
        closeDialog(elements.modalOverlay);
        const callback = modalCallback;
        modalCallback = null;
        callback?.("all");
      });
      elements.modalConfirm.parentNode.insertBefore(button, elements.modalConfirm);
    }

    // Hide cancel button if cancelText is not provided
    elements.modalCancel.style.display = cancelText ? "" : "none";
    
    if (image) {
        // Image viewer mode
        elements.modalInput.style.display = "none";
        elements.modalHint.innerHTML = `<div style="text-align: center; padding: 10px; background: var(--bg-primary); border-radius: 4px;">
            <img src="${image}" style="max-width: 100%; max-height: 70vh; border-radius: 2px; display: block; margin: 0 auto;">
        </div>`;
        elements.modalHint.style.fontSize = "14px";
        elements.modalCancel.style.display = "none";
        // Make modal wider for images
        elements.modal.style.maxWidth = "90vw";
        elements.modal.style.width = "auto";
    } else if (message) {
        // Message mode
        elements.modalInput.style.display = "none";
        elements.modalHint.innerHTML = message;
        elements.modalHint.style.fontSize = "14px";
        elements.modalHint.style.color = "var(--text-primary)";
        // In legacy app.js version, message mode sometimes hid cancel button
        // but ui.js version kept it. Let's keep it visible by default unless specified.
    } else {
        // Input mode
        elements.modalInput.style.display = "";
        elements.modalHint.style.fontSize = "";
        elements.modalHint.style.color = "";
        elements.modalCancel.style.display = ""; 
        elements.modalInput.placeholder = usePlaceholder || "";
        elements.modalInput.value = useValue;
        elements.modalHint.textContent = hint || "";
        
    }

    openDialog(elements.modalOverlay, {
      initialFocus: () => preferredModalControl(!message && !image),
      onRequestClose: hideModal,
    });
    if (!message && !image && elements.modalInput.value) {
      queueMicrotask(() => {
        const len = elements.modalInput.value.length;
        elements.modalInput.setSelectionRange(len, len);
      });
    }

    return new Promise((resolve) => {
      const onAbort = () => {
        if (modalCallback === finish) hideModal();
      };
      const finish = value => {
        signal?.removeEventListener("abort", onAbort);
        resolve(value);
      };
      modalCallback = finish;
      signal?.addEventListener("abort", onAbort, { once: true });
      if (signal?.aborted) onAbort();
    });
}

export function showConfirmDialog(options) {
    const { title, message, confirmText = t("modal.confirm_button"), cancelText = t("modal.cancel_button"), isDanger = false, extraText = null, signal = null } = options;
    return showModal({ title, message, confirmText, cancelText, isDanger, extraText, signal });
}

export function hideModal() {
    closeDialog(elements.modalOverlay);
    if (modalCallback) {
      modalCallback(null);
      modalCallback = null;
    }
}

export function confirmModal() {
    const inputVisible = elements.modalInput && getComputedStyle(elements.modalInput).display !== "none";
    const value = inputVisible ? elements.modalInput.value.trim() : true;
    closeDialog(elements.modalOverlay);
    if (modalCallback) {
      modalCallback(value);
      modalCallback = null;
    }
}

export function initElements() {
    elements.fileTree = document.getElementById("file-tree");
    elements.favoritesPanel = document.getElementById("favorites-panel");
    elements.favoritesTree = document.getElementById("favorites-tree");
    elements.recentFilesPanel = document.getElementById("recent-files-panel");
    elements.recentFilesList = document.getElementById("recent-files-list");
    elements.tabsContainer = document.getElementById("tabs-container");
    elements.editorContainer = document.getElementById("editor-container");
    elements.assetPreview = document.getElementById("asset-preview");
    elements.welcomeScreen = document.getElementById("welcome-screen");
    elements.breadcrumb = document.getElementById("toolbar-breadcrumb");
    elements.explorerBreadcrumb = document.getElementById("explorer-breadcrumb");
    elements.breadcrumbCopy = document.getElementById("breadcrumb-copy");
    elements.fileSearch = document.getElementById("file-search");
    elements.fileSearchClear = document.getElementById("file-search-clear");
    elements.fileSearchCount = document.getElementById("file-search-count");
    elements.fileFilter = document.getElementById("file-filter");
    elements.fileFilterIcon = document.getElementById("file-filter-icon");
    elements.btnFilenameSearch = document.getElementById("btn-filename-search");
    elements.btnContentSearch = document.getElementById("btn-content-search");
    elements.toastContainer = document.getElementById("toast-container");
    elements.sidebar = document.getElementById("sidebar");
    elements.sidebarOverlay = document.getElementById("sidebar-overlay");
    elements.activityExplorer = document.getElementById("activity-explorer");
    elements.activitySearch = document.getElementById("activity-search");
    elements.activitySourceControl = document.getElementById("activity-source-control");
    elements.activitySftp = document.getElementById("activity-sftp");
    elements.viewExplorer = document.getElementById("view-explorer");
    elements.viewSearch = document.getElementById("view-search");
    elements.viewSourceControl = document.getElementById("view-source-control");
    elements.viewSftp = document.getElementById("view-sftp");
    elements.sourceControlPanels = document.getElementById("source-control-panels");
    elements.sourceControlUnavailable = document.getElementById("source-control-unavailable");
    if (elements.sourceControlPanels) {
      for (const panelId of ["git-panel", "gitea-panel"]) {
        const panel = document.getElementById(panelId);
        if (panel) elements.sourceControlPanels.appendChild(panel);
      }
    }
    elements.globalSearchInput = document.getElementById("global-search-input");
    elements.globalReplaceInput = document.getElementById("global-replace-input");
    elements.globalSearchInclude = document.getElementById("global-search-include");
    elements.globalSearchExclude = document.getElementById("global-search-exclude");
    elements.globalSearchResults = document.getElementById("global-search-results");
    elements.globalSearchLoading = document.getElementById("global-search-loading");
    elements.btnMatchCase = document.getElementById("btn-match-case");
    elements.btnMatchWord = document.getElementById("btn-match-word");
    elements.btnUseRegex = document.getElementById("btn-use-regex");
    elements.btnToggleReplaceAll = document.getElementById("btn-toggle-replace-all");
    elements.btnGlobalReplaceAll = document.getElementById("btn-global-replace-all");
    elements.globalReplaceContainer = document.getElementById("global-replace-container");
    elements.btnTogglePatterns = document.getElementById("btn-toggle-patterns");
    elements.globalPatternsContainer = document.getElementById("global-patterns-container");
    elements.resizeHandle = document.getElementById("resize-handle");
    elements.statusPosition = document.getElementById("status-position");
    elements.statusIndent = document.getElementById("status-indent");
    elements.statusEncoding = document.getElementById("status-encoding");
    elements.statusLanguage = document.getElementById("status-language");
    elements.statusConnection = document.getElementById("status-connection");
    elements.statusRepository = document.getElementById("status-repository");
    elements.btnSave = document.getElementById("btn-save");
    elements.btnSaveAll = document.getElementById("btn-save-all");
    elements.btnUndo = document.getElementById("btn-undo");
    elements.btnRedo = document.getElementById("btn-redo");
    elements.btnFormat = document.getElementById("btn-format");
    elements.btnMenu = document.getElementById("btn-menu");
    elements.btnSearch = document.getElementById("btn-search");
    elements.btnRefresh = document.getElementById("btn-refresh");
    elements.btnDonate = document.getElementById("btn-donate");
    elements.modalDonationOverlay = document.getElementById("modal-donation-overlay");
    elements.btnCloseDonation = document.getElementById("btn-close-donation");
    elements.btnSupport = document.getElementById("btn-support");
    elements.btnSupportGuide = document.getElementById("btn-support-guide");
    elements.modalSupportOverlay = document.getElementById("modal-support-overlay");
    elements.btnCloseSupport = document.getElementById("btn-close-support");
    elements.btnSupportShortcuts = document.getElementById("btn-support-shortcuts");
    elements.btnSupportFeature = document.getElementById("btn-support-feature");
    elements.btnSupportIssue = document.getElementById("btn-support-issue");
    elements.btnGithubStar = document.getElementById("btn-github-star");
    elements.btnGithubFollow = document.getElementById("btn-github-follow");
    elements.appVersionDisplay = document.getElementById("app-version-display");
    elements.groupMarkdown = document.getElementById("group-markdown");
    elements.btnMarkdownPreview = document.getElementById("btn-markdown-preview");

    elements.btnTerminal = document.getElementById("btn-terminal");
    elements.btnAiStudio = document.getElementById("btn-ai-studio");
    elements.btnRestartHa = document.getElementById("btn-restart-ha");
    elements.btnDevTools = document.getElementById("btn-dev-tools");
    elements.btnAppSettings = document.getElementById("btn-app-settings");
    elements.btnValidate = document.getElementById("btn-validate");
    elements.btnToggleAll = document.getElementById("btn-toggle-all");
    elements.btnCloseSidebar = document.getElementById("btn-close-sidebar");
    elements.btnShowHidden = document.getElementById("btn-show-hidden");
    elements.btnNewFile = document.getElementById("btn-new-file");
    elements.btnNewFolder = document.getElementById("btn-new-folder");
    elements.btnNewFileSidebar = document.getElementById("btn-new-file-sidebar");
    elements.btnNewFolderSidebar = document.getElementById("btn-new-folder-sidebar");
    elements.btnToggleSelect = document.getElementById("btn-toggle-select");
    elements.btnCollapseAllFolders = document.getElementById("btn-collapse-all-folders");
    elements.btnOneTabMode = document.getElementById("btn-one-tab-mode");
    elements.selectionToolbar = document.getElementById("selection-toolbar");
    elements.selectionModeLabel = document.getElementById("selection-mode-label");
    elements.selectionCount = document.getElementById("selection-count");
    elements.btnDownloadSelected = document.getElementById("btn-download-selected");
    elements.btnDeleteSelected = document.getElementById("btn-delete-selected");
    elements.btnCancelSelection = document.getElementById("btn-cancel-selection");
    elements.themeToggle = document.getElementById("theme-toggle");
    elements.themeMenu = document.getElementById("theme-menu");
    elements.themeIcon = document.getElementById("theme-icon");
    elements.themeLabel = document.getElementById("theme-label");
    elements.modalOverlay = document.getElementById("modal-overlay");
    elements.modal = document.getElementById("modal");
    elements.modalTitle = document.getElementById("modal-title");
    elements.modalInput = document.getElementById("modal-input");
    elements.modalHint = document.getElementById("modal-hint");
    elements.modalConfirm = document.getElementById("modal-confirm");
    elements.modalCancel = document.getElementById("modal-cancel");
    elements.modalClose = document.getElementById("modal-close");
    elements.contextMenu = document.getElementById("context-menu");
    elements.tabContextMenu = document.getElementById("tab-context-menu");
    elements.btnUpload = document.getElementById("btn-upload");
    elements.btnDownload = document.getElementById("btn-download");
    elements.btnUploadFolder = document.getElementById("btn-upload-folder");
    elements.btnDownloadFolder = document.getElementById("btn-download-folder");
    elements.fileUploadInput = document.getElementById("file-upload-input");
    elements.folderUploadInput = document.getElementById("folder-upload-input");
    elements.btnGitPull = document.getElementById("btn-git-pull");
    elements.btnGitPush = document.getElementById("btn-git-push");
    elements.btnGitStatus = document.getElementById("btn-git-status");
    elements.btnGitSettings = document.getElementById("btn-git-settings");
    elements.btnGitHelp = document.getElementById("btn-git-help");
    elements.btnGitRefresh = document.getElementById("btn-git-refresh");
    elements.btnGitCollapse = document.getElementById("btn-git-collapse");
    elements.btnFileTreeCollapse = document.getElementById("btn-file-tree-collapse");
    elements.btnGitHistory = document.getElementById("btn-git-history");
    elements.btnStageSelected = document.getElementById("btn-stage-selected");
    elements.btnStageAll = document.getElementById("btn-stage-all");
    elements.btnUnstageAll = document.getElementById("btn-unstage-all");
    elements.btnCommitStaged = document.getElementById("btn-commit-staged");
    
    elements.btnGiteaPull = document.getElementById("btn-gitea-pull");
    elements.btnGiteaPush = document.getElementById("btn-gitea-push");
    elements.btnGiteaStatus = document.getElementById("btn-gitea-status");
    elements.btnGiteaSettings = document.getElementById("btn-gitea-settings");
    elements.btnGiteaHelp = document.getElementById("btn-gitea-help");
    elements.btnGiteaRefresh = document.getElementById("btn-gitea-refresh");
    elements.btnGiteaCollapse = document.getElementById("btn-gitea-collapse");
    elements.btnGiteaHistory = document.getElementById("btn-gitea-history");
    elements.btnGiteaStageSelected = document.getElementById("btn-gitea-stage-selected");
    elements.btnGiteaStageAll = document.getElementById("btn-gitea-stage-all");
    elements.btnGiteaUnstageAll = document.getElementById("btn-gitea-unstage-all");
    elements.btnGiteaCommitStaged = document.getElementById("btn-gitea-commit-staged");

    elements.loadingOverlay = document.getElementById("loading-overlay");
    elements.loadingText = document.getElementById("loading-text");
    elements.shortcutsOverlay = document.getElementById("shortcuts-overlay");
    elements.shortcutsClose = document.getElementById("shortcuts-close");
    elements.btnWelcomeNewFile = document.getElementById("btn-welcome-new-file");
    elements.btnWelcomeUploadFile = document.getElementById("btn-welcome-upload-file");
    
    elements.commandPaletteOverlay = document.getElementById("command-palette-overlay");
    elements.commandPaletteInput = document.getElementById("command-palette-input");
    elements.commandPaletteResults = document.getElementById("command-palette-results");

    elements.searchWidget = document.getElementById("search-widget");
    elements.searchToggle = document.getElementById("search-toggle-replace");
    elements.searchFindInput = document.getElementById("search-find-input");
    elements.searchReplaceInput = document.getElementById("search-replace-input");
    elements.searchPrev = document.getElementById("search-prev");
    elements.searchNext = document.getElementById("search-next");
    elements.searchClose = document.getElementById("search-close");
    elements.searchReplaceRow = document.getElementById("search-replace-row");
    elements.searchReplaceBtn = document.getElementById("search-replace");
    elements.searchReplaceAllBtn = document.getElementById("search-replace-all");
    elements.searchCount = document.getElementById("search-results-count");
    elements.searchCaseSensitiveBtn = document.getElementById("search-case-sensitive");
    elements.searchWholeWordBtn = document.getElementById("search-whole-word");
    elements.searchUseRegexBtn = document.getElementById("search-use-regex");

    // Secondary Search Widget
    elements.secondarySearchWidget = document.getElementById("secondary-search-widget");
    elements.secondarySearchToggle = document.getElementById("secondary-search-toggle-replace");
    elements.secondarySearchFindInput = document.getElementById("secondary-search-find-input");
    elements.secondarySearchReplaceInput = document.getElementById("secondary-search-replace-input");
    elements.secondarySearchPrev = document.getElementById("secondary-search-prev");
    elements.secondarySearchNext = document.getElementById("secondary-search-next");
    elements.secondarySearchClose = document.getElementById("secondary-search-close");
    elements.secondarySearchReplaceRow = document.getElementById("secondary-search-replace-row");
    elements.secondarySearchReplaceBtn = document.getElementById("secondary-search-replace");
    elements.secondarySearchReplaceAllBtn = document.getElementById("secondary-search-replace-all");
    elements.secondarySearchCount = document.getElementById("secondary-search-results-count");
    elements.secondarySearchCaseSensitiveBtn = document.getElementById("secondary-search-case-sensitive");
    elements.secondarySearchWholeWordBtn = document.getElementById("secondary-search-whole-word");
    elements.secondarySearchUseRegexBtn = document.getElementById("secondary-search-use-regex");

    // AI Studio
    elements.aiSidebar = document.getElementById("ai-sidebar");
    elements.btnCloseAI = document.getElementById("btn-close-ai");
    elements.aiChatMessages = document.getElementById("ai-chat-messages");
    elements.aiChatInput = document.getElementById("ai-chat-input");
    elements.btnAiSend = document.getElementById("btn-ai-send");
}

export function applyEditorSettings() {
    if (!state.editor && !state.primaryEditor) return;

    // Drive font via CSS custom properties — these cascade into .CodeMirror
    // which has its own font-family/font-size rules that inline wrapper styles can't override
    document.documentElement.style.setProperty('--editor-font-family', state.fontFamily);
    document.documentElement.style.setProperty('--editor-font-size', state.fontSize + 'px');

    // When a file is open, tabs.js owns indent settings (per-file detected or editorconfig).
    // Only apply global indent preference when no file is loaded.
    const applyIndent = !state.activeTab;

    // Refresh editors so CodeMirror recalculates character measurements
    if (state.primaryEditor) {
      state.primaryEditor.setOption('lineNumbers', state.showLineNumbers);
      state.primaryEditor.setOption('lineWrapping', state.wordWrap);
      if (applyIndent) {
        state.primaryEditor.setOption('tabSize', state.tabSize);
        state.primaryEditor.setOption('indentWithTabs', state.indentWithTabs);
        state.primaryEditor.setOption('indentUnit', state.indentWithTabs ? 1 : state.tabSize);
      }
      state.primaryEditor.removeOverlay('show-whitespace');
      if (state.showWhitespace) state.primaryEditor.addOverlay('show-whitespace');
      state.primaryEditor.refresh();
    }

    if (state.secondaryEditor) {
      state.secondaryEditor.setOption('lineNumbers', state.showLineNumbers);
      state.secondaryEditor.setOption('lineWrapping', state.wordWrap);
      if (applyIndent) {
        state.secondaryEditor.setOption('tabSize', state.tabSize);
        state.secondaryEditor.setOption('indentWithTabs', state.indentWithTabs);
        state.secondaryEditor.setOption('indentUnit', state.indentWithTabs ? 1 : state.tabSize);
      }
      state.secondaryEditor.removeOverlay('show-whitespace');
      if (state.showWhitespace) state.secondaryEditor.addOverlay('show-whitespace');
      state.secondaryEditor.refresh();
    }

    if (state.editor && state.editor !== state.primaryEditor && state.editor !== state.secondaryEditor) {
      state.editor.setOption('lineNumbers', state.showLineNumbers);
      state.editor.setOption('lineWrapping', state.wordWrap);
      if (applyIndent) {
        state.editor.setOption('tabSize', state.tabSize);
        state.editor.setOption('indentWithTabs', state.indentWithTabs);
        state.editor.setOption('indentUnit', state.indentWithTabs ? 1 : state.tabSize);
      }
      state.editor.removeOverlay('show-whitespace');
      if (state.showWhitespace) state.editor.addOverlay('show-whitespace');
      state.editor.refresh();
    }

    const minimapEl = document.getElementById('minimap');
    if (minimapEl) {
      minimapEl.style.display = state.showMinimap ? 'block' : 'none';
    }

    applyMinimapState(state.primaryEditor, state.secondaryEditor, state.showMinimap, state.activeTab);
}

export function applyLayoutSettings() {
    if (elements.sidebar && document.body.dataset.workspaceMode === 'desktop') {
      elements.sidebar.style.width = `${constrainSidebarWidth(state.sidebarWidth)}px`;
    } else if (elements.sidebar) {
      elements.sidebar.style.removeProperty('width');
    }
    
    document.body.setAttribute('data-tab-position', state.tabPosition);
    document.body.classList.toggle('file-tree-compact', state.fileTreeCompact);
    document.body.classList.toggle('file-tree-no-icons', !state.fileTreeShowIcons);

    // Show/hide folder navigation elements based on tree mode
    const explorerBreadcrumb = elements.explorerBreadcrumb || document.getElementById("explorer-breadcrumb");
    const backBtn = document.getElementById("btn-nav-back");
    if (explorerBreadcrumb) explorerBreadcrumb.style.display = state.treeCollapsableMode ? "none" : "";
    if (backBtn) backBtn.style.display = state.treeCollapsableMode ? "none" : "";
}

export function setThemePreset(preset) {
    state.themePreset = preset;
    if (preset === 'auto') {
        state.theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? 'dark' : 'light';
    } else if (preset === 'native' || preset === 'light' || preset === 'solarizedLight') {
      state.theme = 'light';
    } else if (['dark', 'highContrast', 'solarizedDark', 'ocean', 'dracula', 'glass', 'midnightBlue'].includes(preset)) {
      state.theme = 'dark';
    } else {
        // Fallback for new themes or custom
        state.theme = 'dark';
    }
    applyTheme();
    eventBus.emit('settings:save');
}

export function setAccentColor(color) {
    state.accentColor = color;
    applyTheme();
    eventBus.emit('settings:save');
}

export function setTheme(theme) {
    state.theme = theme;
    applyTheme();
    eventBus.emit('settings:save');
}

export function setButtonLoading(button, isLoading) {
    setControlPending(button, isLoading);
}

export function setFileTreeLoading(isLoading) {
    if (elements.fileTree) {
        if (isLoading) {
            elements.fileTree.classList.add("loading");
            // Show skeletons
            elements.fileTree.innerHTML = `
                <div class="ui-skeleton skeleton file-skeleton"></div>
                <div class="ui-skeleton skeleton file-skeleton" style="width: 70%;"></div>
                <div class="ui-skeleton skeleton file-skeleton" style="width: 85%;"></div>
                <div class="ui-skeleton skeleton file-skeleton" style="width: 60%;"></div>
                <div class="ui-skeleton skeleton file-skeleton" style="width: 90%;"></div>
            `;
        } else {
            elements.fileTree.classList.remove("loading");
        }
    }
}
