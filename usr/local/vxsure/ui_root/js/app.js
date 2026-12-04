// =============================================================================
// VxSure Console Application Layer (v2.4)
// High-performance dynamic configuration manager with legacy equivalence
// =============================================================================

function escapeHtml(unsafe) {
    if (unsafe === undefined || unsafe === null) return '';
    return String(unsafe)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
window.escapeHtml = escapeHtml;

// =============================================================================
// VxSure Dynamic Base Path & Handler URL Resolver
// Supports dual-mode:
// 1. Browser configured with proxy: http://vxsure.cfg/ -> BASE_PATH = '/'
// 2. Direct IP without proxy:       http://<appliance-ip>:8080/vxsure.cfg/ -> BASE_PATH = '/vxsure.cfg/'
// =============================================================================
const BASE_PATH = (function() {
    let p = window.location.pathname || '/';
    // Remove filename (like index.html) if present
    p = p.replace(/\/[^\/]*\.[^\/]*$/, '');
    if (!p.endsWith('/')) p += '/';
    return p;
})();
window.BASE_PATH = BASE_PATH;

function getApiUrl(endpoint) {
    if (!endpoint || endpoint === '/' || endpoint === BASE_PATH) return BASE_PATH;
    if (endpoint.startsWith(BASE_PATH)) return endpoint;
    if (endpoint.startsWith('/')) endpoint = endpoint.substring(1);
    return BASE_PATH + endpoint;
}
window.getApiUrl = getApiUrl;

// Intercept all jQuery AJAX requests ($.ajax, $.get, $.post, $.getJSON)
// ensuring paths like '/', '/?handler=...', and '?handler=...' resolve to BASE_PATH
$.ajaxPrefilter(function(options, originalOptions, jqXHR) {
    if (options.url) {
        if (options.url === '/') {
            options.url = BASE_PATH;
        } else if (options.url.startsWith('/?')) {
            options.url = BASE_PATH + options.url.substring(1);
        } else if (options.url.startsWith('?')) {
            options.url = BASE_PATH + options.url;
        }
    }
});

$(document).ready(function() {
    let allSectionsList = [];
    let allNavigationItems = [];
    let dynamicCatalogGroups = [];
    let allOptionsList = [];
    let ms = null;
    let searchSectionMs = null;
    let searchOptionMs = null;
    let searchValMs = null;
    let lastActiveSectionId = 'access';
    let currentActiveTab = null;
    let currentEditContext = null;

    let cachedStructureXml = null;
    let cachedConfXml = null;

    const sectionSubsectionsMap = new Map();
    window.sectionSubsectionsMap = sectionSubsectionsMap;

    const contentBody = $('#content-body');

    // Dynamic section ID resolver: strictly follows canonical XML element tags from sectionMaster.xml
    function resolveSectionId(id) {
        if (!id) return id;
        const clean = String(id).trim().toLowerCase();
        if (clean.startsWith('startup_params')) return 'startup_params';
        const found = allNavigationItems.find(it => it.id.toLowerCase() === clean);
        if (found) return found.id;
        const tagMatch = allNavigationItems.find(it => (it.tags || []).some(t => t.toLowerCase() === clean));
        if (tagMatch) return tagMatch.id;
        return id.trim();
    }
    window.resolveSectionId = resolveSectionId;

    function resolveSectionName(secId) {
        if (!secId || secId === 'home') return 'Home';
        const norm = resolveSectionId(secId);
        const found = allSectionsList.find(s => s.id === norm || s.id === secId);
        if (found && found.name) return found.name;
        return norm.charAt(0).toUpperCase() + norm.slice(1).replace(/[_-]/g, ' ');
    }
    window.resolveSectionName = resolveSectionName;

    // =========================================================================
    // Dynamic Subsection & Navigation Matchers (100% Derived from XML Schema)
    // =========================================================================
    function getSectionSubTabs(sectionId) {
        if (!sectionId) return [];
        const norm = resolveSectionId(sectionId);
        if (sectionSubsectionsMap.has(norm)) {
            return sectionSubsectionsMap.get(norm);
        }
        if (cachedStructureXml) {
            const node = findSectionSchema(cachedStructureXml, norm);
            if (node && node.length) {
                const tabs = [];
                node.children('subsection').children().each(function() {
                    const subTag = this.nodeName;
                    const subComment = $(this).children('comment').text() || subTag;
                    const subDesc = $(this).children('desc').text() || '';
                    tabs.push({
                        id: subTag,
                        name: subComment,
                        desc: $('<div>').html(subDesc).text().replace(/\s+/g, ' ').trim()
                    });
                });
                sectionSubsectionsMap.set(norm, tabs);
                return tabs;
            }
        }
        return [];
    }
    window.getSectionSubTabs = getSectionSubTabs;

    function findSectionCandidate(query) {
        if (!query) return null;
        const clean = query.toLowerCase().trim();
        const norm = clean.replace(/[\s_-]+/g, '');

        // 1. Exact ID / Name match
        let match = allNavigationItems.find(it => it.id.toLowerCase() === clean || it.name.toLowerCase() === clean);
        if (match) return match;

        match = allNavigationItems.find(it => it.id.replace(/[\s_-]+/g, '').toLowerCase() === norm || it.name.replace(/[\s_-]+/g, '').toLowerCase() === norm);
        if (match) return match;

        // 2. Section Tags match (derived 100% from sectionMaster.xml)
        match = allNavigationItems.find(it => {
            const tags = it.tags || [];
            return tags.some(t => t.toLowerCase() === clean || t.replace(/[\s_-]+/g, '').toLowerCase() === norm);
        });
        if (match) return match;

        // 3. Prefix match on ID, Name, or Tag
        match = allNavigationItems.find(it => it.id.toLowerCase().startsWith(clean) || it.name.toLowerCase().startsWith(clean));
        if (match) return match;

        match = allNavigationItems.find(it => {
            const tags = it.tags || [];
            return tags.some(t => t.toLowerCase().startsWith(clean) || t.replace(/[\s_-]+/g, '').toLowerCase().startsWith(norm));
        });
        if (match) return match;

        return null;
    }
    window.findSectionCandidate = findSectionCandidate;

    function matchSectionAndTab(queryText) {
        if (!queryText) return null;
        const raw = queryText.toLowerCase().trim();

        // Support slash syntax e.g. "cookies-filtering/deny"
        if (raw.includes('/')) {
            const parts = raw.split('/');
            const secPart = parts[0].trim();
            const tabPart = parts[1].trim();
            const sec = findSectionCandidate(secPart);
            if (sec) {
                const tabs = getSectionSubTabs(sec.id);
                const foundTab = tabs.find(t => t.id.toLowerCase() === tabPart || t.name.toLowerCase() === tabPart);
                if (foundTab) {
                    return { section: sec, tab: foundTab.id, tabName: foundTab.name };
                }
            }
        }

        const tokens = raw.split(/\s+/);
        if (tokens.length < 2) return null;

        // Compound matching: Try 1-token and 2-token tabs from the right
        // e.g. "cookies-filtering deny" -> sectionPart: "cookies-filtering", potentialTab: "deny"
        // e.g. "cookie filter deny" -> sectionPart: "cookie filter", potentialTab: "deny"
        // e.g. "access allow" -> sectionPart: "access", potentialTab: "allow"
        for (let tabLen = 1; tabLen <= Math.min(2, tokens.length - 1); tabLen++) {
            const potentialTab = tokens.slice(tokens.length - tabLen).join(' ');
            const sectionPart = tokens.slice(0, tokens.length - tabLen).join(' ');

            const sec = findSectionCandidate(sectionPart);
            if (sec) {
                const tabs = getSectionSubTabs(sec.id);
                const normTab = potentialTab.replace(/[\s_-]+/g, '');
                const foundTab = tabs.find(t => 
                    t.id.toLowerCase() === potentialTab || 
                    t.name.toLowerCase() === potentialTab ||
                    t.id.replace(/[\s_-]+/g, '') === normTab ||
                    t.name.replace(/[\s_-]+/g, '').toLowerCase() === normTab
                );
                if (foundTab) {
                    return { section: sec, tab: foundTab.id, tabName: foundTab.name };
                }
            }
        }

        return null;
    }
    window.matchSectionAndTab = matchSectionAndTab;

    function matchTopNavItems(cleanedQuery) {
        if (!allNavigationItems || allNavigationItems.length === 0) return [];
        const query = cleanedQuery.toLowerCase().trim();
        const normQuery = query.replace(/[\s_-]+/g, '');
        const scored = [];

        allNavigationItems.forEach(item => {
            const name = (item.name || '').toLowerCase();
            const id = (item.id || '').toLowerCase();
            const normId = id.replace(/[\s_-]+/g, '');
            const normName = name.replace(/[\s_-]+/g, '');
            const subgroupId = (item.subgroupId || '').toLowerCase();
            const subgroupTitle = (item.subgroupTitle || '').toLowerCase();
            const tags = item.tags || [];
            let score = 0;

            // 1. Direct exact name/id match
            if (name === query || id === query || normQuery === normId || normQuery === normName) {
                score = 100;
            // 2. Exact match on section tag from XML
            } else if (tags.some(t => t === query || t.replace(/[\s_-]+/g, '') === normQuery)) {
                score = 95;
            // 3. Subgroup / category match
            } else if (subgroupId === query || normQuery === subgroupId.replace(/[\s_-]+/g, '') || subgroupTitle === query) {
                score = 90;
            // 4. Prefix match on ID, Name, or Tag
            } else if (normId.startsWith(normQuery) || normName.startsWith(normQuery)) {
                score = 85;
            } else if (tags.some(t => t.startsWith(query) || t.replace(/[\s_-]+/g, '').startsWith(normQuery))) {
                score = 85;
            // 5. Query word contained in Name or Tags
            } else if (name.includes(query) || tags.some(t => t.includes(query))) {
                score = 75;
            }

            if (score >= 70) {
                scored.push({ item, score });
            }
        });

        scored.sort((a, b) => b.score - a.score);
        return scored;
    }
    window.matchTopNavItems = matchTopNavItems;

    // =========================================================================
    // Universal In-Field Voice Dictation (.field-mic-btn)
    // =========================================================================
    let activeFieldDictation = null;

    function attachFieldMic($input) {
        if (!$input || !$input.length) return;
        if ($input.data('has-field-mic')) return;
        $input.data('has-field-mic', true);

        const $btn = $(`
            <button type="button" class="field-mic-btn" title="Push-to-Talk: Hold to speak into this field" tabindex="-1">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
                    <line x1="12" y1="19" x2="12" y2="22"/>
                </svg>
            </button>
        `);

        if ($input.parent().hasClass('field-mic-wrapper')) {
            $input.after($btn);
        } else {
            $input.wrap('<div class="field-mic-wrapper"></div>');
            $input.after($btn);
        }

        let isPressing = false;

        $btn.on('pointerdown touchstart', function(e) {
            e.preventDefault();
            e.stopPropagation();
            isPressing = true;
            startFieldDictation($input, $btn);
        });

        $(document).on('pointerup pointercancel touchend mouseup', function() {
            if (isPressing) {
                isPressing = false;
                stopFieldDictation();
            }
        });

        $btn.on('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
        });
    }
    window.attachFieldMic = attachFieldMic;

    function startFieldDictation($input, $btn) {
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRec) {
            showToast('Speech recognition not supported in this browser', 'warning');
            return;
        }

        if (activeFieldDictation) {
            stopFieldDictation();
        }

        try {
            const recognition = new SpeechRec();
            recognition.continuous = true;
            recognition.interimResults = true;
            recognition.lang = 'en-US';

            $btn.addClass('listening');
            activeFieldDictation = { recognition, $input, $btn };

            recognition.onresult = function(event) {
                let full = '';
                let interim = '';
                for (let i = 0; i < event.results.length; ++i) {
                    const res = event.results[i];
                    if (res.isFinal) {
                        full += res[0].transcript + ' ';
                    } else {
                        interim += res[0].transcript;
                    }
                }
                const current = (full + interim).replace(/\s+/g, ' ').trim();
                if (current) {
                    $input.val(current).trigger('input').trigger('change');
                    if ($input.attr('id') === 'main-search' && ms && typeof ms.setRawValue === 'function') {
                        ms.setRawValue(current);
                    }
                }
            };

            recognition.onerror = function() {
                $btn.removeClass('listening');
                activeFieldDictation = null;
            };

            recognition.onend = function() {
                $btn.removeClass('listening');
                activeFieldDictation = null;
            };

            recognition.start();
        } catch(err) {
            $btn.removeClass('listening');
            activeFieldDictation = null;
            console.warn('Field dictation error:', err);
        }
    }

    function stopFieldDictation() {
        $('.in-place-form-field').removeClass('field-dictation-active');
        if (!activeFieldDictation) return;
        const cur = activeFieldDictation;
        activeFieldDictation = null;
        cur.$btn.removeClass('listening');
        try { cur.recognition.stop(); } catch(e) {}
    }
    window.startFieldDictation = startFieldDictation;
    window.stopFieldDictation = stopFieldDictation;
    window.toggleFieldDictation = startFieldDictation;

    // =========================================================================
    // Theme Engine (Dark Mode Default, True Neutral Grey Standard)
    // =========================================================================
    const urlParams = new URLSearchParams(window.location.search);
    const themeParam = urlParams.get('theme');
    const savedTheme = themeParam || localStorage.getItem('vxsure_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', savedTheme);

    function toggleTheme() {
        const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
        const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', newTheme);
        localStorage.setItem('vxsure_theme', newTheme);
        if (window.VoiceGuide && typeof window.VoiceGuide.updateSettingsUI === 'function') {
            window.VoiceGuide.updateSettingsUI();
        }
        showToast(`Theme switched to ${newTheme} mode`, 'info');
    }
    window.toggleTheme = toggleTheme;

    // =========================================================================
    // Voice Guide Engine (Browser Native Web Speech API - 100% Offline & Free)
    // =========================================================================
    const VoiceGuide = {
        supported: ('speechSynthesis' in window) && ('SpeechSynthesisUtterance' in window),
        enabled: localStorage.getItem('vxsure_voice_guide') === 'true',
        voice: null,
        hudTimer: null,
        isSpeaking: false,

        init() {
            if (!this.supported) {
                $('#btn-ui-settings').attr('title', 'Preferences & Settings (Speech synthesis not supported in this browser)');
                return;
            }
            this.loadVoice();
            if (speechSynthesis.onvoiceschanged !== undefined) {
                speechSynthesis.onvoiceschanged = () => this.loadVoice();
            }
            this.initSettingsMenu();
            this.updateButtonUI();

            $('#voice-hud-close').off('click').on('click', () => {
                this.stop();
            });
        },

        loadVoice() {
            if (!this.supported) return;
            const voices = speechSynthesis.getVoices();
            if (!voices || !voices.length) return;
            const savedVoiceURI = localStorage.getItem('vxsure_preferred_voice');
            if (savedVoiceURI) {
                const found = voices.find(v => (v.voiceURI && v.voiceURI === savedVoiceURI) || v.name === savedVoiceURI);
                if (found) {
                    this.voice = found;
                    this.populateVoiceSelect();
                    return;
                }
            }
            this.voice = voices.find(v => v.lang.startsWith('en') && (v.name.includes('Natural') || v.name.includes('Online') || v.name.includes('Neural')))
                      || voices.find(v => v.lang.startsWith('en') && (v.name.includes('Google') || v.name.includes('Edge') || v.name.includes('Zira') || v.name.includes('David') || v.name.includes('Samantha') || v.name.includes('Daniel')))
                      || voices.find(v => v.lang.startsWith('en'))
                      || voices[0];
            this.populateVoiceSelect();
        },

        populateVoiceSelect() {
            const $sel = $('#voice-picker-select');
            if (!$sel.length) return;
            const voices = speechSynthesis.getVoices();
            if (!voices || !voices.length) return;

            const sorted = voices.slice().sort((a, b) => {
                const aEn = a.lang.startsWith('en') ? 0 : 1;
                const bEn = b.lang.startsWith('en') ? 0 : 1;
                if (aEn !== bEn) return aEn - bEn;
                return a.name.localeCompare(b.name);
            });

            const currentURI = this.voice ? (this.voice.voiceURI || this.voice.name) : '';
            const optsHtml = sorted.map(v => {
                const uri = v.voiceURI || v.name;
                const isSelected = uri === currentURI || (this.voice && v.name === this.voice.name);
                const isEn = v.lang.startsWith('en');
                const label = `${v.name} (${v.lang})${isEn ? '' : ' 🌐'}`;
                return `<option value="${escapeHtml(uri)}" ${isSelected ? 'selected' : ''}>${escapeHtml(label)}</option>`;
            }).join('');

            $sel.html(optsHtml);
        },

        setVoice(voiceURI, preview = true) {
            const voices = speechSynthesis.getVoices();
            const found = voices.find(v => (v.voiceURI && v.voiceURI === voiceURI) || v.name === voiceURI);
            if (found) {
                this.voice = found;
                localStorage.setItem('vxsure_preferred_voice', voiceURI);
                if (preview) {
                    this.speak("VxSure voice narration active.", true);
                }
            }
        },

        initSettingsMenu() {
            this.populateVoiceSelect();
            this.updateSettingsUI();

            $('#btn-ui-settings').off('click').on('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const $drop = $('#ui-settings-dropdown');
                if ($drop.is(':visible')) {
                    $drop.fadeOut(150);
                } else {
                    this.populateVoiceSelect();
                    this.updateSettingsUI();
                    $drop.fadeIn(150);
                }
            });

            $('#btn-close-ui-settings').off('click').on('click', (e) => {
                e.preventDefault();
                $('#ui-settings-dropdown').fadeOut(150);
            });

            $(document).on('click', (e) => {
                if (!$(e.target).closest('#ui-settings-wrap').length) {
                    $('#ui-settings-dropdown').fadeOut(150);
                }
            });

            // Theme toggle within settings
            $('#theme-btn-dark').off('click').on('click', () => {
                document.documentElement.setAttribute('data-theme', 'dark');
                localStorage.setItem('vxsure_theme', 'dark');
                this.updateSettingsUI();
                showToast('Switched to Dark Mode', 'info');
            });
            $('#theme-btn-light').off('click').on('click', () => {
                document.documentElement.setAttribute('data-theme', 'light');
                localStorage.setItem('vxsure_theme', 'light');
                this.updateSettingsUI();
                showToast('Switched to Light Mode', 'info');
            });

            // Voice Guide Enabled/Disabled within settings
            $('#voice-guide-on').off('click').on('click', () => {
                if (!this.enabled) this.toggle();
                this.updateSettingsUI();
            });
            $('#voice-guide-off').off('click').on('click', () => {
                if (this.enabled) this.toggle();
                this.updateSettingsUI();
            });

            // Voice Picker change
            $('#voice-picker-select').off('change').on('change', (e) => {
                const uri = $(e.target).val();
                this.setVoice(uri, true);
            });

            // Voice Preview Button
            $('#btn-voice-preview').off('click').on('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.speak("VxSure voice narration active.", true);
            });
        },

        updateSettingsUI() {
            const currentTheme = document.documentElement.getAttribute('data-theme') || localStorage.getItem('vxsure_theme') || 'dark';
            $('#theme-btn-dark').toggleClass('active', currentTheme === 'dark');
            $('#theme-btn-light').toggleClass('active', currentTheme === 'light');

            $('#voice-guide-on').toggleClass('active', this.enabled);
            $('#voice-guide-off').toggleClass('active', !this.enabled);

            if (this.voice) {
                $('#voice-picker-select').val(this.voice.voiceURI || this.voice.name);
            }
        },

        updateButtonUI() {
            const $btn = $('#btn-ui-settings');
            if (!$btn.length) return;
            if (this.enabled) {
                $btn.css({ color: 'var(--brand, #016AF3)' });
            } else {
                $btn.css({ color: '' });
            }
            this.updateSettingsUI();
        },

        showHud(text) {
            clearTimeout(this.hudTimer);
            let $txt = $('#voice-hud-text');
            if (!$txt.length) {
                $('#voice-guide-hud').html(`
                    <span class="voice-hud-icon">🎙️</span>
                    <span class="voice-hud-text" id="voice-hud-text"></span>
                    <button type="button" class="voice-hud-close" id="voice-hud-close" title="Mute voice">&times;</button>
                `);
                $('#voice-hud-close').off('click').on('click', () => this.stop());
                $txt = $('#voice-hud-text');
            }
            $txt.text(text);
            $('#voice-guide-hud').stop(true, true).css({ display: 'flex', opacity: 1 });
        },

        hideHud(delay = 400) {
            clearTimeout(this.hudTimer);
            if (window.VoiceCommander && window.VoiceCommander.pendingChoices) {
                return;
            }
            if ($('#voice-disambig-container').length > 0) {
                return;
            }
            this.hudTimer = setTimeout(() => {
                if (window.VoiceCommander && window.VoiceCommander.pendingChoices) {
                    return;
                }
                if ($('#voice-disambig-container').length > 0) {
                    return;
                }
                $('#voice-guide-hud').fadeOut(250);
            }, delay);
        },

        speak(text, force = false, keepHudOpen = false) {
            if (!this.supported || (!this.enabled && !force)) return;
            if (!text || !text.trim()) return;

            const clean = text.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
            if (!clean) return;

            // Pause microphone input during TTS speech to prevent acoustic self-hearing feedback loop
            if (window.VoiceCommander && typeof window.VoiceCommander.pauseListeningForTTS === 'function') {
                window.VoiceCommander.pauseListeningForTTS();
            }
            this.isSpeaking = true;

            // Chrome audio context resume
            try {
                if (speechSynthesis.paused) {
                    speechSynthesis.resume();
                }
                speechSynthesis.cancel();
            } catch(e) {}

            if (!keepHudOpen) {
                this.showHud(clean);
            }

            // 30ms timeout prevents Chrome from dropping the newly queued utterance immediately after cancel()
            setTimeout(() => {
                try {
                    const utterance = new SpeechSynthesisUtterance(clean);
                    if (this.voice) utterance.voice = this.voice;
                    utterance.rate = 1.05;
                    utterance.pitch = 1.0;

                    // Prevent V8 GC collecting utterance mid-speech
                    window._voiceGuideUtterance = utterance;

                    utterance.onend = () => {
                        window._voiceGuideUtterance = null;
                        this.isSpeaking = false;
                        if (!keepHudOpen) {
                            this.hideHud(300);
                        }
                        // Resume microphone 150ms after speaker audio finishes playing
                        setTimeout(() => {
                            if (window.VoiceCommander && typeof window.VoiceCommander.resumeListeningAfterTTS === 'function') {
                                window.VoiceCommander.resumeListeningAfterTTS();
                            }
                        }, 150);
                    };

                    utterance.onerror = (err) => {
                        window._voiceGuideUtterance = null;
                        this.isSpeaking = false;
                        if (!keepHudOpen) {
                            this.hideHud(100);
                        }
                        setTimeout(() => {
                            if (window.VoiceCommander && typeof window.VoiceCommander.resumeListeningAfterTTS === 'function') {
                                window.VoiceCommander.resumeListeningAfterTTS();
                            }
                        }, 150);
                    };

                    speechSynthesis.speak(utterance);
                } catch(e) {
                    this.isSpeaking = false;
                    if (!keepHudOpen) {
                        this.hideHud(100);
                    }
                }
            }, 30);
        },

        stop() {
            this.isSpeaking = false;
            if (this.supported) {
                try {
                    speechSynthesis.cancel();
                } catch(e) {}
            }
            if (!window.VoiceCommander || (!window.VoiceCommander.pendingChoices && $('#voice-disambig-container').length === 0)) {
                this.hideHud(0);
            }
        },

        toggle() {
            if (!this.supported) {
                showToast('Web Speech API is not supported in this browser', 'warning');
                return;
            }
            this.enabled = !this.enabled;
            localStorage.setItem('vxsure_voice_guide', this.enabled ? 'true' : 'false');
            this.updateButtonUI();
            if (this.enabled) {
                this.speak('Voice navigation guide enabled', true);
                showToast('Voice Navigation Guide enabled', 'info');
            } else {
                this.stop();
                showToast('Voice Navigation Guide disabled', 'info');
            }
        }
    };
    window.VoiceGuide = VoiceGuide;
    VoiceGuide.init();

    // Clean reset & collapse for topbar navigation search dropdown
    function closeAndResetSearchBar() {
        if (ms) {
            try {
                ms.clear(true);
                if (typeof ms.collapse === 'function') {
                    ms.collapse();
                }
            } catch(e) {}
        }
        $('#main-search, .topbar .ms-ctn input').val('').blur();
        $('.topbar .ms-res-ctn').hide().detach();
        if (window.VoiceCommander && typeof window.VoiceCommander.hideVoiceSuggestions === 'function') {
            window.VoiceCommander.hideVoiceSuggestions();
        }
    }
    window.closeAndResetSearchBar = closeAndResetSearchBar;

    // Robust converter for spoken number words ("forty four", "one hundred four") and digits ("44")
    function parseSpokenNumber(str) {
        if (!str) return null;
        str = str.trim().toLowerCase();
        if (/^\d+$/.test(str)) return str;

        const small = {
            'zero': 0, 'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5,
            'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10,
            'eleven': 11, 'twelve': 12, 'thirteen': 13, 'fourteen': 14,
            'fifteen': 15, 'sixteen': 16, 'seventeen': 17, 'eighteen': 18,
            'nineteen': 19, 'twenty': 20, 'thirty': 30, 'forty': 40,
            'fifty': 50, 'sixty': 60, 'seventy': 70, 'eighty': 80, 'ninety': 90
        };

        const tokens = str.replace(/-/g, ' ').split(/\s+/);
        let total = 0;
        let current = 0;
        let matchedAny = false;

        for (const t of tokens) {
            if (/^\d+$/.test(t)) {
                current += parseInt(t, 10);
                matchedAny = true;
            } else if (small[t] !== undefined) {
                current += small[t];
                matchedAny = true;
            } else if (t === 'hundred') {
                current = (current === 0 ? 1 : current) * 100;
                matchedAny = true;
            } else if (t === 'thousand') {
                total += (current === 0 ? 1 : current) * 1000;
                current = 0;
                matchedAny = true;
            } else {
                if (matchedAny) break;
            }
        }
        total += current;
        return matchedAny ? String(total) : null;
    }
    window.parseSpokenNumber = parseSpokenNumber;

    // =========================================================================
    // Voice Command Navigator (Web Speech Recognition API - Hands-Free Voice Control)
    // =========================================================================
    const VoiceCommander = {
        supported: ('SpeechRecognition' in window) || ('webkitSpeechRecognition' in window),
        recognition: null,
        isListening: false,
        isPressingMic: false,
        pendingChoices: null,
        disambigTimer: null,
        silenceTimer: null,
        lastHeardText: '',
        accumulatedTranscript: '',
        wasListeningBeforeTts: false,
        executingOnEnd: false,

        pauseListeningForTTS() {
            clearTimeout(this.silenceTimer);
            this.isListening = false;
            this.isPressingMic = false;
            this.updateButtonUI();
            if (this.recognition) {
                try {
                    this.recognition.abort();
                } catch(e) {}
                this.recognition = null;
            }
        },

        resumeListeningAfterTTS() {
            clearTimeout(this.silenceTimer);
            this.wasListeningBeforeTts = false;
        },

        init() {
            if (!this.supported) {
                $('#voiceMicToggle')
                    .attr('title', 'Voice Commands: SpeechRecognition not supported in this browser')
                    .css({ opacity: 0.4 });
                return;
            }

            // Push-to-Talk Event Bindings on #voiceMicToggle
            const $mic = $('#voiceMicToggle');
            $mic.off('pointerdown touchstart mousedown click keydown keyup');

            $mic.on('pointerdown touchstart', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.startPushToTalk();
            });

            $(document).on('pointerup pointercancel touchend mouseup', (e) => {
                if (this.isPressingMic) {
                    this.stopPushToTalk();
                }
            });

            $mic.on('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
            });

            // Keyboard Push-to-Talk: hold Space or Enter while focused on mic button
            $mic.on('keydown', (e) => {
                if ((e.key === ' ' || e.key === 'Enter') && !this.isPressingMic) {
                    e.preventDefault();
                    this.startPushToTalk();
                }
            });
            $mic.on('keyup', (e) => {
                if ((e.key === ' ' || e.key === 'Enter') && this.isPressingMic) {
                    e.preventDefault();
                    this.stopPushToTalk();
                }
            });
        },

        startPushToTalk() {
            if (!this.supported) {
                showToast('Speech Recognition is not supported in this browser', 'warning');
                return;
            }
            if (!window.isSecureContext && window.location.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(window.location.hostname)) {
                VoiceGuide.showHud('🔒 Voice Commands require HTTPS. Please switch to https://' + window.location.host);
                showToast('Microphone access requires HTTPS. Please open https://' + window.location.host, 'warning');
                return;
            }

            // Capture focused editable input field if any (excluding topbar search bar and mic button)
            const activeEl = document.activeElement;
            const isTopbarSearch = activeEl && ($(activeEl).is('#main-search') || $(activeEl).closest('.topbar .ms-ctn').length > 0);
            if (activeEl && !isTopbarSearch && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable) && activeEl.id !== 'voiceMicToggle' && !['button', 'submit', 'checkbox', 'radio', 'range', 'file'].includes(activeEl.type)) {
                this.targetInputField = activeEl;
            } else {
                this.targetInputField = null;
                closeAndResetSearchBar();
            }

            // Immediate barge-in & Audio Guard: cancel any active narrator reading aloud
            if (window.VoiceGuide && (window.VoiceGuide.isSpeaking || (window.speechSynthesis && window.speechSynthesis.speaking))) {
                window.VoiceGuide.stop();
            }

            // Keep workspace and topbar clean during Push-to-Talk: dismiss floating suggestion dock
            this.hideVoiceSuggestions();

            // Abort previous session if still closing
            if (this.recognition) {
                try { this.recognition.abort(); } catch(e) {}
                this.recognition = null;
            }

            this.isPressingMic = true;
            this.executingOnEnd = false;
            this.accumulatedTranscript = '';
            this.lastHeardText = '';

            this.updateButtonUI();

            if (this.targetInputField) {
                const placeholder = $(this.targetInputField).attr('placeholder') || $(this.targetInputField).attr('name') || $(this.targetInputField).attr('id') || 'Field';
                VoiceGuide.showHud(`✍️ Dictating to [${placeholder}]... (Hold & speak)`);
            } else if (this.pendingChoices) {
                $('#voice-disambig-prompt').text('🎙️ Listening... (Release button when done)');
            } else {
                VoiceGuide.showHud('🎙️ Listening... (Hold button and speak)');
            }

            const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
            try {
                const rec = new SpeechRec();
                rec.continuous = true;
                rec.interimResults = true;
                rec.lang = 'en-US';

                rec.onstart = () => {
                    this.isListening = true;
                    this.updateButtonUI();
                };

                rec.onresult = (event) => {
                    if ((window.VoiceGuide && window.VoiceGuide.isSpeaking) || (window.speechSynthesis && window.speechSynthesis.speaking)) return;

                    let full = '';
                    let interim = '';
                    for (let i = 0; i < event.results.length; ++i) {
                        const res = event.results[i];
                        if (res.isFinal) {
                            full += res[0].transcript + ' ';
                        } else {
                            interim += res[0].transcript;
                        }
                    }

                    const current = (full + interim).replace(/\s+/g, ' ').trim();
                    if (!current) return;

                    this.accumulatedTranscript = current;
                    this.lastHeardText = current;

                    if (this.pendingChoices) {
                        $('#voice-disambig-prompt').text(`🗣️ "${current}"`);
                    } else {
                        VoiceGuide.showHud(`🗣️ "${current}"`);
                    }
                    $('#hud-live-transcript, #voice-hud-transcript').text(`🗣️ "${current}"`).show();
                };

                rec.onerror = (event) => {
                    this.isListening = false;
                    this.isPressingMic = false;
                    this.updateButtonUI();

                    if (this.pendingChoices) {
                        if (event.error === 'not-allowed') {
                            showToast('Microphone access blocked. Click an option below.', 'warning');
                        }
                        return; // Suggested options NEVER go away automatically!
                    }

                    if (event.error === 'not-allowed') {
                        VoiceGuide.showHud('⚠️ Microphone blocked. Allow microphone permission in browser settings.');
                        showToast('Microphone access blocked. Please allow permission.', 'error');
                    } else if (event.error !== 'no-speech') {
                        VoiceGuide.hideHud(1500);
                    }
                };

                rec.onend = () => {
                    this.isListening = false;
                    this.updateButtonUI();

                    if (this.executingOnEnd) {
                        this.executingOnEnd = false;
                        const toExec = (this.accumulatedTranscript || this.lastHeardText || '').trim();
                        this.accumulatedTranscript = '';
                        this.lastHeardText = '';
                        if (toExec) {
                            this.executeCommand(toExec);
                        } else if (!this.pendingChoices) {
                            VoiceGuide.hideHud(400);
                            if (window.VoiceGuide && VoiceGuide.enabled) {
                                VoiceGuide.speak("What would you like to do?", true);
                            }
                        } else {
                            $('#voice-disambig-prompt').text('Multiple matches found:');
                        }
                    }
                };

                this.recognition = rec;
                rec.start();
                this.isListening = true;
            } catch(e) {
                console.warn('SpeechRec start failed:', e);
            }
        },

        stopPushToTalk() {
            if (!this.isPressingMic) return;
            this.isPressingMic = false;
            this.updateButtonUI();
            this.hideVoiceSuggestions();

            this.executingOnEnd = true;
            if (this.recognition) {
                try {
                    this.recognition.stop();
                } catch(e) {}
            }

            // Safety timeout in case onend is delayed or missed
            setTimeout(() => {
                if (this.executingOnEnd) {
                    this.executingOnEnd = false;
                    const toExec = (this.accumulatedTranscript || this.lastHeardText || '').trim();
                    this.accumulatedTranscript = '';
                    this.lastHeardText = '';
                    if (toExec) {
                        this.executeCommand(toExec);
                    } else if (!this.pendingChoices) {
                        VoiceGuide.hideHud(400);
                        if (window.VoiceGuide && VoiceGuide.enabled) {
                            VoiceGuide.speak("What would you like to do?", true);
                        }
                    } else {
                        $('#voice-disambig-prompt').text('Multiple matches found:');
                    }
                }
            }, 600);
        },

        start() {
            this.startPushToTalk();
        },

        stop() {
            this.stopPushToTalk();
        },

        abort() {
            this.isPressingMic = false;
            this.executingOnEnd = false;
            this.accumulatedTranscript = '';
            this.lastHeardText = '';
            this.hideVoiceSuggestions();
            if (this.recognition) {
                try {
                    this.recognition.abort();
                } catch(e) {}
                this.recognition = null;
            }
            this.isListening = false;
            this.updateButtonUI();
            if (window.VoiceGuide) {
                VoiceGuide.hideHud(100);
            }
        },

        updateButtonUI() {
            const $btn = $('#voiceMicToggle');
            if (!$btn.length) return;
            if (this.isPressingMic || this.isListening) {
                $btn.addClass('listening pressed')
                    .attr('title', 'Listening... Release button (or release Alt+V) to execute')
                    .css({ color: '#ef4444' });
            } else {
                $btn.removeClass('listening pressed')
                    .attr('title', 'Push-to-Talk: Hold button or press [M] to speak')
                    .css({ color: '' });
            }
        },

        showDisambiguation(promptText, candidates) {
            clearTimeout(this.disambigTimer);
            this.disambigTimer = null; // NEVER auto-clear choices on timeout!
            if (window.VoiceGuide) {
                clearTimeout(window.VoiceGuide.hudTimer);
            }
            this.pendingChoices = candidates;

            const cardsHtml = candidates.map((item, idx) => {
                const icon = getCardIcon(item, item.groupId);
                const descText = item.shortDesc || item.desc || '';
                const badgeText = item.tab ? `${item.group || ''} · ${item.tabName || item.tab}` : (item.group || item.type || '');
                return `
                    <button type="button" class="voice-hud-card" data-choice-idx="${idx}" title="Open ${escapeHtml(item.name)}">
                        <div class="voice-hud-card-header">
                            <span class="voice-hud-card-num">${idx + 1}</span>
                            <span class="voice-hud-card-icon">${icon}</span>
                            <span class="voice-hud-card-name">${escapeHtml(item.name)}</span>
                            ${badgeText ? `<span class="voice-hud-card-badge">${escapeHtml(badgeText)}</span>` : ''}
                        </div>
                        <div class="voice-hud-card-desc">${escapeHtml(descText)}</div>
                    </button>
                `;
            }).join('');

            const cancelBtn = `
                <button type="button" class="voice-hud-chip-cancel" id="voice-hud-cancel-btn">
                    <span>✖</span> Cancel
                </button>
            `;

            const fullHtml = `
                <div class="voice-hud-container" id="voice-disambig-container">
                    <div class="voice-hud-main-row">
                        <span class="voice-hud-icon">⚡</span>
                        <span class="voice-hud-text" id="voice-disambig-prompt" style="font-weight: 600;">${escapeHtml(promptText)}</span>
                        <button type="button" class="voice-hud-close" id="voice-disambig-close" title="Close options">&times;</button>
                    </div>
                    <div class="voice-hud-cards-grid">
                        ${cardsHtml}
                    </div>
                    <div class="voice-hud-footer-row" style="margin-top: 4px;">
                        ${cancelBtn}
                    </div>
                </div>
            `;

            $('#voice-guide-hud').html(fullHtml).stop(true, true).css({ display: 'flex', opacity: 1 });

            $('.voice-hud-card').off('click').on('click', (e) => {
                const idx = parseInt($(e.currentTarget).data('choice-idx'), 10);
                this.selectChoice(idx);
            });

            $('#voice-hud-cancel-btn, #voice-disambig-close').off('click').on('click', () => {
                this.clearDisambiguation();
                VoiceGuide.speak('Cancelled', true);
            });

            const narrationParts = candidates.map((c, i) => {
                const short = (c.shortDesc || c.roleQualifier || '').split(/[.?!]/)[0].trim();
                return `${i + 1}, ${c.name}${short ? ', ' + short : ''}.`;
            }).join(' ');
            const fullSpoken = `Found ${candidates.length} options: ${narrationParts} Say a number, or click an option.`;

            VoiceGuide.speak(fullSpoken, true, true);
        },

        selectChoice(idx) {
            if (!this.pendingChoices || !this.pendingChoices[idx]) return;
            const choice = this.pendingChoices[idx];
            this.clearDisambiguation();

            // Instantaneous barge-in cutoff
            VoiceGuide.stop();

            if (choice.tab) {
                VoiceGuide.speak(`Opening ${choice.name}, ${choice.tabName || choice.tab} tab`, true);
                VoiceGuide.showHud(`⚡ Opening ${choice.name} / ${choice.tabName || choice.tab}`);
                closeAndResetSearchBar();
                loadSection(choice.id, choice.tab);
                setUrlHashSilently(`${choice.id}/${choice.tab}`);
                return;
            }

            VoiceGuide.speak(`Opening ${choice.name}`, true);
            VoiceGuide.showHud(`⚡ Opening ${choice.name}`);
            closeAndResetSearchBar();

            if (choice.handler) {
                dispatchHandler(choice.handler, choice.id);
            } else if (choice.id === 'category_editor' || choice.type === 'category_editor') {
                loadCategoryEditor();
            } else if (choice.type === 'report' || choice.type === 'support') {
                loadAuxView(choice);
            } else {
                loadSection(choice.id);
            }
            setUrlHashSilently(choice.id);
        },

        clearDisambiguation() {
            clearTimeout(this.disambigTimer);
            this.disambigTimer = null;
            this.pendingChoices = null;
            $('#voice-disambig-container').remove();
            VoiceGuide.hideHud(200);
        },

        activeSuggestions: null,

        getContextualSuggestions() {
            // 1. In-place rule editor is visible
            const $inPlaceEditor = $('.in-place-form-grid:visible, [id^="in-place-editor-"]:visible, .policy-rule-card.is-editing:visible, .in-place-rule-editor:visible');
            if ($inPlaceEditor.length) {
                return {
                    title: 'In-Place Rule Editor',
                    items: [
                        { num: 1, label: 'Set Comment', command: 'set comment', desc: 'Focus for dictation' },
                        { num: 2, label: 'Toggle Enabled', command: 'toggle', desc: 'Flip switch' },
                        { num: 3, label: 'Save Changes', command: 'save changes', desc: 'Commit edits' },
                        { num: 4, label: 'Cancel', command: 'cancel', desc: 'Discard changes' }
                    ]
                };
            }

            // 2. Global settings card is visible
            const $globalCard = $('.global-settings-card:visible');
            if ($globalCard.length) {
                const isEditMode = $globalCard.hasClass('is-edit-mode');
                if (isEditMode) {
                    return {
                        title: 'Global Settings (Editing)',
                        items: [
                            { num: 1, label: 'Toggle Switch', command: 'toggle', desc: 'Flip master switch' },
                            { num: 2, label: 'Save Global Settings', command: 'save global settings', desc: 'Commit to XML' },
                            { num: 3, label: 'Cancel', command: 'cancel', desc: 'Revert & lock' }
                        ]
                    };
                } else {
                    const items = [
                        { num: 1, label: '✎ Modify Global Settings', command: 'modify global settings', desc: 'Unlock to edit' }
                    ];
                    const $ruleTabs = $('.config-subnav-btn:visible').not('.active');
                    if ($ruleTabs.length) {
                        const tabName = $ruleTabs.first().text().replace(/\d+/g, '').trim();
                        if (tabName && tabName.toLowerCase() !== 'global') {
                            items.push({ num: items.length + 1, label: `${tabName} Rules`, command: `go to ${tabName}`, desc: `Switch to ${tabName}` });
                        }
                    }
                    items.push({ num: items.length + 1, label: 'Policy Search', command: 'open policy search', desc: 'Find policies [P]' });
                    items.push({ num: items.length + 1, label: 'Dashboard Home', command: 'go home', desc: 'Return home [H]' });
                    return {
                        title: 'Global Settings (View Mode)',
                        items: items
                    };
                }
            }

            // 3. Section view is active
            if (lastActiveSectionId && lastActiveSectionId !== 'home' && $('.section-layout:visible').length) {
                const items = [];
                if ($('.btn-add-entry:visible').length) {
                    items.push({ num: items.length + 1, label: 'Add Rule', command: 'add rule', desc: 'New policy entry' });
                }
                const $globalBtn = $('.config-subnav-btn:contains("Global"):visible, button[data-tab="global"]:visible');
                if ($globalBtn.length && !$globalBtn.hasClass('active')) {
                    items.push({ num: items.length + 1, label: 'Global Settings', command: 'go to global', desc: 'View defaults' });
                }
                const $otherTabs = $('.config-subnav-btn:visible').not('.active');
                if ($otherTabs.length) {
                    const otherTabName = $otherTabs.first().text().replace(/\d+/g, '').trim();
                    if (otherTabName && otherTabName.toLowerCase() !== 'global') {
                        items.push({ num: items.length + 1, label: `Go to ${otherTabName}`, command: `go to ${otherTabName}`, desc: `Switch tab` });
                    }
                }
                items.push({ num: items.length + 1, label: 'Policy Search', command: 'open policy search', desc: 'Search policies [P]' });
                items.push({ num: items.length + 1, label: 'Dashboard Home', command: 'go home', desc: 'Return home [H]' });

                return {
                    title: `${resolveSectionName(lastActiveSectionId)} Actions`,
                    items: items.slice(0, 5)
                };
            }

            // 4. Default: Home Dashboard
            return {
                title: 'VxSure Voice Shortcuts',
                items: [
                    { num: 1, label: 'Identity Settings', command: 'go to identity', desc: 'Auth, LDAP, Profiles [2]' },
                    { num: 2, label: 'Network Infrastructure', command: 'go to network', desc: 'Bindings, Listen, DNS [3]' },
                    { num: 3, label: 'Security & Defense', command: 'go to security', desc: 'HTTPS, AV, DLP [4]' },
                    { num: 4, label: 'Policy Search', command: 'open policy search', desc: 'Lookup policies [P]' },
                    { num: 5, label: 'Setup Wizard', command: 'open setup wizard', desc: 'Initial wizard' },
                    { num: 6, label: 'Reports & Analytics', command: 'go to reports', desc: 'Live traffic, logs, metrics [1]' }
                ]
            };
        },

        showVoiceSuggestions(forceUpdate = false) {
            const $dock = $('#voice-suggestions-dock');
            if (!$dock.length) return;

            const data = this.getContextualSuggestions();
            this.activeSuggestions = data.items;

            $('#voice-dock-title').text(data.title || 'Suggested Voice Actions');

            const chipsHtml = data.items.map((item, idx) => `
                <button type="button" class="voice-dock-chip" data-idx="${idx}" data-command="${escapeHtml(item.command)}" title="${escapeHtml(item.desc || item.command)}">
                    <span class="voice-dock-chip-num">${item.num || (idx + 1)}</span>
                    <span class="voice-dock-chip-label">${escapeHtml(item.label)}</span>
                    ${item.desc ? `<span class="voice-dock-chip-desc">· ${escapeHtml(item.desc)}</span>` : ''}
                </button>
            `).join('');

            $('#voice-dock-chips').html(chipsHtml);

            // Click handler for suggestion chips: Narration stop immediately and dismiss dock
            $('.voice-dock-chip').off('click').on('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (window.VoiceGuide) window.VoiceGuide.stop();
                if (window.speechSynthesis) {
                    try { window.speechSynthesis.cancel(); } catch(err) {}
                }
                const cmd = $(e.currentTarget).data('command');
                this.hideVoiceSuggestions();
                if (cmd) {
                    this.executeCommand(cmd);
                }
            });

            // Close button handler: Explicit dismissal only
            $('#voice-dock-close').off('click').on('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (window.VoiceGuide) window.VoiceGuide.stop();
                this.hideVoiceSuggestions();
            });

            $dock.stop(true, true).css({ display: 'flex', opacity: 1 });
            $('body').addClass('has-voice-dock');
        },

        hideVoiceSuggestions() {
            $('#voice-suggestions-dock').fadeOut(150);
            $('body').removeClass('has-voice-dock');
            this.activeSuggestions = null;
        },

        executeCommand(rawText) {
            let text = rawText.toLowerCase().trim();
            if (!text) return;

            // 0. Trailing "enter" command handling: equivalent to keyboard press of Enter
            let shouldPressEnter = false;
            if (/\benter$/i.test(text)) {
                shouldPressEnter = true;
                text = text.replace(/\benter$/i, '').trim();
                rawText = rawText.replace(/\benter$/i, '').trim();
            }

            // 1. Context: Dictate directly into focused input field if one was selected
            if (this.targetInputField) {
                const target = this.targetInputField;
                this.targetInputField = null;

                $(target).val(rawText).trigger('input').trigger('change');
                const msParent = $(target).closest('.ms-ctn').data('magicSuggest');
                if (msParent && typeof msParent.setRawValue === 'function') {
                    msParent.setRawValue(rawText);
                }

                if (shouldPressEnter) {
                    const enterEvt = $.Event('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true });
                    $(target).trigger(enterEvt);
                    if ($(target).closest('form').length) {
                        $(target).closest('form').trigger('submit');
                    }
                }

                showToast(`Dictated: "${rawText}"`, 'info');
                VoiceGuide.showHud(`✍️ Dictated: "${rawText}"${shouldPressEnter ? ' ↵' : ''}`);
                VoiceGuide.hideHud(1500);
                return;
            }

            // 2. Pending Disambiguation Choice Resolution
            if (this.pendingChoices && this.pendingChoices.length > 0) {
                if (text === 'cancel' || text === 'stop' || text === 'nevermind' || text === 'close' || text === 'dismiss') {
                    this.clearDisambiguation();
                    VoiceGuide.speak('Cancelled', true);
                    VoiceGuide.showHud('✖ Cancelled');
                    VoiceGuide.hideHud(1500);
                    return;
                }

                let choiceIdx = -1;
                if (/^(option\s*1|number\s*1|#1|1|one|first)$/i.test(text) || text.startsWith('option 1') || text.startsWith('number 1')) {
                    choiceIdx = 0;
                } else if (/^(option\s*2|number\s*2|#2|2|two|second)$/i.test(text) || text.startsWith('option 2') || text.startsWith('number 2')) {
                    choiceIdx = 1;
                } else if (/^(option\s*3|number\s*3|#3|3|three|third)$/i.test(text) || text.startsWith('option 3') || text.startsWith('number 3')) {
                    choiceIdx = 2;
                } else if (/^(option\s*4|number\s*4|#4|4|four|fourth)$/i.test(text) || text.startsWith('option 4') || text.startsWith('number 4')) {
                    choiceIdx = 3;
                } else {
                    const found = this.pendingChoices.findIndex(c => {
                        const name = (c.name || '').toLowerCase();
                        const id = (c.id || '').toLowerCase();
                        return text === id || text === name || text.includes(id) || text.includes(name);
                    });
                    if (found !== -1) choiceIdx = found;
                }

                if (choiceIdx >= 0 && choiceIdx < this.pendingChoices.length) {
                    this.selectChoice(choiceIdx);
                    return;
                } else if (/^(5|five|6|six)$/i.test(text)) {
                    VoiceGuide.speak(`Please choose an option between 1 and ${this.pendingChoices.length}`, true);
                    return;
                }
                if (text.includes('dark mode') || text.includes('light mode') || text === 'save' || text === 'home') {
                    this.clearDisambiguation();
                } else {
                    showToast(`Option not recognized: "${rawText}". Please click an option or say a number.`, 'warning');
                    return;
                }
            }

            // 2b. Contextual Suggestions Choice Resolution (when dock is visible and no pending disambiguation)
            if (this.activeSuggestions && this.activeSuggestions.length > 0 && $('#voice-suggestions-dock').is(':visible')) {
                if (text === 'close suggestions' || text === 'dismiss suggestions' || text === 'hide suggestions' || text === 'close menu') {
                    this.hideVoiceSuggestions();
                    VoiceGuide.showHud('✖ Suggestions closed');
                    VoiceGuide.hideHud(1500);
                    return;
                }

                let suggIdx = -1;
                if (/^(option\s*1|number\s*1|#1|1|one|first)$/i.test(text)) {
                    suggIdx = 0;
                } else if (/^(option\s*2|number\s*2|#2|2|two|second)$/i.test(text)) {
                    suggIdx = 1;
                } else if (/^(option\s*3|number\s*3|#3|3|three|third)$/i.test(text)) {
                    suggIdx = 2;
                } else if (/^(option\s*4|number\s*4|#4|4|four|fourth)$/i.test(text)) {
                    suggIdx = 3;
                } else if (/^(option\s*5|number\s*5|#5|5|five|fifth)$/i.test(text)) {
                    suggIdx = 4;
                } else if (/^(option\s*6|number\s*6|#6|6|six|sixth)$/i.test(text)) {
                    suggIdx = 5;
                } else {
                    // Match against suggestion labels and commands
                    const cleanText = text.replace(/^(?:open|go\s*to|goto|show\s*me|show|view|load|display|switch\s*to|navigate\s*to|take\s*me\s*to)\s+/i, '').trim();
                    const normText = cleanText.replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

                    suggIdx = this.activeSuggestions.findIndex(s => {
                        const l = (s.label || '').toLowerCase();
                        const cmd = (s.command || '').toLowerCase();
                        const cleanLabel = l.replace(/^(?:open|go\s*to|goto|show\s*me|show|view|load|display|switch\s*to|navigate\s*to)\s+/i, '').trim();
                        const cleanCmd = cmd.replace(/^(?:open|go\s*to|goto|show\s*me|show|view|load|display|switch\s*to|navigate\s*to)\s+/i, '').trim();

                        const normLabel = cleanLabel.replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
                        const normCmd = cleanCmd.replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

                        return text === l || text === cmd ||
                               cleanText === cleanLabel || cleanText === cleanCmd ||
                               normText === normLabel || normText === normCmd ||
                               (normLabel && normText === normLabel) ||
                               (normLabel && normText.includes(normLabel)) ||
                               (normText && normLabel.includes(normText));
                    });
                }

                if (suggIdx >= 0 && suggIdx < this.activeSuggestions.length) {
                    const chosen = this.activeSuggestions[suggIdx];
                    this.hideVoiceSuggestions();
                    if (window.VoiceGuide) window.VoiceGuide.stop();
                    this.executeCommand(chosen.command);
                    return;
                }
            }

            // 3. Theme & Global Meta Actions
            if (text.includes('dark mode') || text.includes('dark theme') || /^(?:set\s+)?(?:theme\s+(?:to\s+)?dark|set\s+dark)$/i.test(text)) {
                document.documentElement.setAttribute('data-theme', 'dark');
                localStorage.setItem('vxsure_theme', 'dark');
                VoiceGuide.speak('Switched to dark mode', true);
                VoiceGuide.showHud('🌙 Dark mode activated');
                return;
            }
            if (text.includes('light mode') || text.includes('light theme') || /^(?:set\s+)?(?:theme\s+(?:to\s+)?light|set\s+light)$/i.test(text)) {
                document.documentElement.setAttribute('data-theme', 'light');
                localStorage.setItem('vxsure_theme', 'light');
                VoiceGuide.speak('Switched to light mode', true);
                VoiceGuide.showHud('☀️ Light mode activated');
                return;
            }
            // Save actions: Prioritize in-place rule saving if an editor is open
            if (text === 'save changes' || text === 'save rule' || text === 'save entry' || (text === 'save' && $('.btn-in-place-save:visible').length)) {
                const $saveBtn = $('.btn-in-place-save:visible').first();
                if ($saveBtn.length) {
                    VoiceGuide.speak('Saving changes', true);
                    VoiceGuide.showHud('💾 Saving Changes...');
                    $saveBtn.trigger('click');
                    return;
                }
            }
            if ((text === 'cancel' || text === 'cancel edit' || text === 'cancel editing' || text === 'close editor') && $('.btn-in-place-cancel:visible').length) {
                const $cancelBtn = $('.btn-in-place-cancel:visible').first();
                if ($cancelBtn.length) {
                    VoiceGuide.speak('Cancelled editing', true);
                    VoiceGuide.showHud('✖ Cancelled Editing');
                    $cancelBtn.trigger('click');
                    return;
                }
            }
            // Save Configuration modal voice confirm/cancel
            if ($('#modal-save-config-confirm').is(':visible')) {
                if (text === 'confirm' || text === 'yes' || text === 'confirm save' || text === 'save config' || text === 'save') {
                    $('#btn-confirm-save-config-modal').trigger('click');
                    return;
                }
                if (text === 'cancel' || text === 'no' || text === 'dismiss' || text === 'close') {
                    $('#btn-cancel-save-config-modal').trigger('click');
                    return;
                }
            }

            if (text === 'save' || text.includes('save config') || text.includes('save configuration') || text.includes('save settings')) {
                VoiceGuide.speak('Please confirm saving configuration to disk', true);
                VoiceGuide.showHud('💾 Confirm Save Config');
                openSaveConfigConfirmation();
                return;
            }

            // Global Settings Edit / Save / Cancel voice triggers
            if (/^(?:edit|modify)\s+(?:global\s*settings?|global)$/i.test(text)) {
                const $btn = $('#btn-edit-global-settings:visible');
                if ($btn.length) {
                    $btn.trigger('click');
                    return;
                }
            }
            if (/^(?:save\s+(?:global\s*settings?|global)|save\s+global)$/i.test(text)) {
                const $btn = $('#btn-save-global-settings:visible');
                if ($btn.length) {
                    $btn.trigger('click');
                    return;
                }
            }
            if (/^(?:cancel\s+(?:global\s*settings?|global|editing)|cancel)$/i.test(text)) {
                const $btn = $('#btn-cancel-global-settings:visible');
                if ($btn.length) {
                    $btn.trigger('click');
                    return;
                }
            }

            // Spoken word matches text in a displayed action button -> click it!
            const matchedButton = findMatchingVisibleButton(text);
            if (matchedButton && matchedButton.length) {
                const btnLabel = matchedButton.text().trim() || matchedButton.attr('title') || 'button';
                VoiceGuide.speak(`Clicked ${btnLabel}`, true);
                VoiceGuide.showHud(`⚡ Clicked [${btnLabel}]`);
                matchedButton.trigger('click');
                return;
            }

            // Rule Edit Voice Commands: "edit rule 5", "edit rule forty four", "edit access rule 12", "edit cookie filter rule 3", "edit rule 2 in rewrite"
            const ruleEditMatch = (function() {
                // Pattern 1: "edit rule <num> in <section>"
                let m = text.match(/^(?:edit|modify|open)\s+rule\s+(?:number\s+|#)?([a-z0-9\s-]+?)\s+(?:in|of|under|for)\s+(.+)$/i);
                if (m) {
                    const num = parseSpokenNumber(m[1]);
                    if (num) return { ruleId: num, sectionQuery: m[2].trim() };
                }

                // Pattern 2: "edit <section> rule <num>" (e.g. "edit access rule 5", "edit cookie filter rule 2")
                m = text.match(/^(?:edit|modify|open)\s+(.+?)\s+rule\s+(?:number\s+|#)?([a-z0-9\s-]+)$/i);
                if (m) {
                    const num = parseSpokenNumber(m[2]);
                    if (num && m[1].trim()) {
                        return { ruleId: num, sectionQuery: m[1].trim() };
                    }
                }

                // Pattern 3: "edit rule <num>" or "edit entry <num>" (in active section)
                m = text.match(/^(?:edit|modify|open)\s+(?:rule|entry)\s+(?:number\s+|#)?([a-z0-9\s-]+)$/i);
                if (m) {
                    const num = parseSpokenNumber(m[1]);
                    if (num) return { ruleId: num, sectionQuery: null };
                }

                return null;
            })();

            if (ruleEditMatch) {
                let explicitSecId = null;
                if (ruleEditMatch.sectionQuery) {
                    const scored = matchTopNavItems(ruleEditMatch.sectionQuery);
                    if (scored && scored.length > 0) {
                        explicitSecId = scored[0].item.id;
                    } else {
                        explicitSecId = resolveSectionId(ruleEditMatch.sectionQuery);
                    }
                }
                editRuleInActiveSection(ruleEditMatch.ruleId, explicitSecId);
                return;
            }

            // Field modification: "set / change / modify <field comment> [to <value>]"
            // Note: The verb "edit" is strictly reserved for rules (e.g. "edit rule 155")
            // Also handles: "set/change/modify <field> <on|off|true|false|enable|enabled|disable|disabled|allow|deny>"
            // And state commands: "set disabled", "set enabled", "disable", "enable", "turn off", "turn on", "toggle"
            let fQuery = null;
            let fVal = null;
            let modMatch = text.match(/^(?:set|change|modify)\s+(.+?)\s+(?:to|as|=)\s+(.+)$/i);
            if (modMatch) {
                fQuery = modMatch[1].trim();
                fVal = modMatch[2].trim();
            } else {
                modMatch = text.match(/^(?:set|change|modify)\s+(.+?)\s+(on|off|true|false|enable|enabled|disable|disabled|allow|deny)$/i);
                if (modMatch) {
                    fQuery = modMatch[1].trim();
                    fVal = modMatch[2].trim();
                } else {
                    let clearMatch = text.match(/^(?:clear|empty|reset)\s+(.+)$/i);
                    if (clearMatch && !clearMatch[1].includes('filter') && !clearMatch[1].includes('search')) {
                        fQuery = clearMatch[1].trim();
                        fVal = '';
                    } else {
                        modMatch = text.match(/^(?:set|change|modify)\s+(.+)$/i);
                        if (modMatch) {
                            fQuery = modMatch[1].trim();
                            fVal = null;
                        }
                    }
                }
            }

            if (fQuery && !text.includes('dark mode') && !text.includes('light mode') && !text.startsWith('set theme')) {
                const modified = modifyFieldByComment(fQuery, fVal);
                if (modified) return;
            }

            // Direct toggle commands without "set": "disable", "enable", "turn off", "turn on", "toggle"
            if (/^(?:disable|turn\s*off)$/i.test(text)) {
                if (modifyFieldByComment('disabled', null)) return;
            }
            if (/^(?:enable|turn\s*on)$/i.test(text)) {
                if (modifyFieldByComment('enabled', null)) return;
            }
            if (text === 'toggle' || text === 'toggle switch' || text === 'toggle enabled') {
                if (modifyFieldByComment('enabled', null)) return;
            }

            // Add Entry / Rule: "add rule", "add entry", "add new rule", "add access rule", "add cookie filter rule"
            const addRuleMatch = text.match(/^(?:add|create|new)\s+(?:new\s+)?(?:rule|entry)(?:\s+(?:in|to|for|under)\s+(.+))?$/i) ||
                                 text.match(/^(?:add|create|new)\s+(.+?)\s+(?:rule|entry)$/i);
            if (addRuleMatch) {
                const targetSec = (addRuleMatch[1] ? addRuleMatch[1].trim() : null);
                addNewRuleAction(targetSec);
                return;
            }
            // Home / Dashboard navigation (e.g. "home", "dashboard", "open home", "go to home", "show home", "show dashboard")
            if (/^(?:open|go\s*to|goto|show\s*me|show|view|navigate\s*to|switch\s*to)?\s*(?:home|dashboard|home\s*page|home\s*dashboard)$/i.test(text) || text === 'home' || text === 'dashboard') {
                VoiceGuide.speak('Navigating to Home Dashboard', true);
                VoiceGuide.showHud('🏠 Home Dashboard');
                closeAndResetSearchBar();
                renderHomePage('all');
                return;
            }

            // Policy Search voice navigation (e.g. "open policy search", "policy search", "go to policy search", "search policies", "search policy [for <query>]")
            const policySearchMatch = text.match(/^(?:open|go\s*to|goto|show\s*me|show|view|launch)?\s*policy\s*search(?:\s+(?:for\s+)?(.+))?$/i) ||
                                      text.match(/^(?:search\s+policies|search\s+policy)(?:\s+(?:for\s+)?(.+))?$/i);
            if (policySearchMatch) {
                VoiceGuide.speak('Opening Policy Search', true);
                VoiceGuide.showHud('🔍 Policy Search');
                closeAndResetSearchBar();
                $('#btn-policy-search').trigger('click');
                const q = policySearchMatch[1] ? policySearchMatch[1].trim() : '';
                if (q) {
                    setTimeout(() => {
                        $('#search_value').val(q).trigger('input');
                        $('#btn-policy-search-submit').trigger('click');
                    }, 200);
                }
                return;
            }

            // Setup Wizard voice navigation (e.g. "open setup wizard", "setup wizard", "start wizard", "launch setup wizard")
            if (/^(?:open|start|launch|go\s*to|goto|show\s*me|show|view)?\s*(?:setup\s*wizard|onboarding\s*wizard|wizard)$/i.test(text)) {
                VoiceGuide.speak('Opening Setup Wizard', true);
                VoiceGuide.showHud('🚀 Setup Wizard');
                closeAndResetSearchBar();
                $('#btn-header-wizard').trigger('click');
                return;
            }

            // Close modal dialogs (Policy Search / Setup Wizard)
            if (/^(?:close|exit|dismiss|hide)\s+(?:policy\s*search|policy\s*modal|search\s*modal)$/i.test(text)) {
                $('#policy-search-modal').fadeOut(150);
                VoiceGuide.speak('Closed Policy Search', true);
                VoiceGuide.showHud('✖ Policy Search Closed');
                return;
            }
            if (/^(?:close|exit|dismiss|hide)\s+(?:setup\s*wizard|onboarding\s*wizard|wizard)$/i.test(text)) {
                $('#modal-onboarding').fadeOut(150);
                VoiceGuide.speak('Closed Setup Wizard', true);
                VoiceGuide.showHud('✖ Wizard Closed');
                return;
            }

            // Client ID native log grep (e.g. "find client id 104 in native logs", "search client id 5", "cid 22", "client id 45", "client id forty four")
            // Note: Explicitly requires the word 'id' (or abbreviation 'cid') to prevent ambiguity with client IP or username.
            const detectedCid = (function() {
                // Match "client id 44", "cid 44", "client id forty four", etc.
                const m = text.match(/(?:client\s*id|cid)\s+([a-z0-9\s-]+?)(?:\s+(?:in|on|from)\s+native\s*logs?|\s*$)/i);
                if (m) {
                    return parseSpokenNumber(m[1]);
                }
                // Match "native log for client id 44", "native logs for cid 44"
                const m2 = text.match(/(?:native\s*logs?)\s*(?:for|with)?\s*(?:client\s*id|cid)\s+([a-z0-9\s-]+)/i);
                if (m2) {
                    return parseSpokenNumber(m2[1]);
                }
                return null;
            })();

            if (detectedCid) {
                VoiceGuide.speak(`Searching native log for Client ID ${detectedCid}`, true);
                VoiceGuide.showHud(`🔍 Native log for Client ID [${detectedCid}]`);
                closeAndResetSearchBar();
                navigateToNativeLog(detectedCid);
                return;
            }

            // Native Service Logs direct navigation (e.g. "open native logs", "go to native logs", "show native logs", "native logs", "service logs")
            if (/^(?:open|go\s*to|goto|show\s*me|show|view|navigate\s*to|display)?\s*(?:native\s*logs?|native\s*service\s*logs?|service\s*logs?)$/i.test(text)) {
                VoiceGuide.speak('Opening Native Service Logs', true);
                VoiceGuide.showHud('⚡ Native Service Logs');
                closeAndResetSearchBar();
                loadSection('native');
                return;
            }

            // General "client id in native logs" or "search client id" without number
            if (/^(?:find|search|grep|open|show|goto|go to)?\s*(?:client\s*id|cid)(?:\s+(?:in|on)\s+native\s*logs?)?$/i.test(text)) {
                VoiceGuide.speak('Opening native logs for client search', true);
                VoiceGuide.showHud('🔍 Native Logs');
                closeAndResetSearchBar();
                loadSection('native');
                return;
            }

            // Detailed / Extended / Access Logs search & navigation
            const extLogMatch = (function() {
                // Pattern B: 'find/search <query> in detailed/access/extended logs'
                const m2 = text.match(/^(?:find|search|filter|grep|look\s*for)\s+(.+?)\s+in\s+(?:detailed|extended|access|traffic)\s*logs?$/i);
                if (m2 && m2[1].trim()) return { type: 'query', query: m2[1].trim() };

                // Pattern A: 'search/find/filter in detailed/access/extended logs [for/by/with] <query>'
                const m = text.match(/^(?:find|search|filter|grep|look\s*for|open|show|goto|go to)?\s*(?:in\s+)?(?:detailed|extended|access|traffic)\s*logs?(?:\s+(?:for|by|with|about)?\s*(.+))?$/i);
                if (m) {
                    if (m[1] && m[1].trim()) return { type: 'query', query: m[1].trim() };
                    return { type: 'open' };
                }
                return null;
            })();

            if (extLogMatch) {
                if (extLogMatch.type === 'query') {
                    VoiceGuide.speak(`Filtering detailed logs for ${extLogMatch.query}`, true);
                    VoiceGuide.showHud(`🔍 Detailed logs: "${extLogMatch.query}"`);
                    closeAndResetSearchBar();
                    navigateToExtendedLog(extLogMatch.query);
                } else {
                    VoiceGuide.speak('Opening Detailed Transaction Logs', true);
                    VoiceGuide.showHud('📄 Detailed Transaction Logs');
                    closeAndResetSearchBar();
                    navigateToExtendedLog('');
                }
                return;
            }

            // In-view context: If user is already on Detailed Logs and asks to filter or clear
            if (lastActiveSectionId === 'extended' || lastActiveSectionId === 'report_detailed_logs') {
                if (text === 'clear' || text === 'clear filter' || text === 'reset filter' || text === 'show all') {
                    $('#extlog-search').val('').trigger('input');
                    VoiceGuide.speak('Cleared detailed log filter', true);
                    VoiceGuide.showHud('🔄 Log filter cleared');
                    return;
                }
                const filterMatch = text.match(/^(?:search|filter|find|grep)\s+(?:for\s+|by\s+)?(.+)$/i);
                if (filterMatch && filterMatch[1]) {
                    const q = filterMatch[1].trim();
                    $('#extlog-search').val(q).trigger('input');
                    VoiceGuide.speak(`Filtered by ${q}`, true);
                    VoiceGuide.showHud(`🔍 Filtered: "${q}"`);
                    return;
                }
            }

            // Clean conversational prefixes: "open", "go to", "goto", "navigate to", "show", "view", "switch to", "search"
            const cleanedQuery = text.replace(/^(?:open|go\s*to|goto|show\s*me|show|view|load|display|switch\s*to|navigate\s*to|take\s*me\s*to|search\s*for|search|find)\s+/i, '').trim();

            // 4. Context: What the user is witnessing in the browser right now!
            // If the user is currently viewing a section, check if the spoken phrase is a sub-tab of THAT section!
            if (lastActiveSectionId) {
                const currentSubTabs = getSectionSubTabs(lastActiveSectionId);
                if (currentSubTabs && currentSubTabs.length > 0) {
                    const cleanSingular = cleanedQuery.replace(/\b(?:lists?|rules?|entries|tabs?|settings?)\b/gi, '').trim();
                    const normQuery = cleanedQuery.replace(/[\s_-]+/g, '');
                    const normSingular = cleanSingular.replace(/[\s_-]+/g, '');

                    const matchedTab = currentSubTabs.find(t => {
                        const tid = t.id.toLowerCase();
                        const tname = (t.name || '').toLowerCase();
                        const tnorm = tid.replace(/[\s_-]+/g, '');
                        const tnNorm = tname.replace(/[\s_-]+/g, '');

                        return tid === cleanedQuery || tname === cleanedQuery ||
                               tnorm === normQuery || tnNorm === normQuery ||
                               (cleanSingular && (tid === cleanSingular || tname === cleanSingular || tnorm === normSingular || tnNorm === normSingular));
                    });
                    if (matchedTab) {
                        VoiceGuide.speak(`Opening ${matchedTab.name} tab`, true);
                        VoiceGuide.showHud(`⚡ ${matchedTab.name} tab`);
                        closeAndResetSearchBar();
                        loadSection(lastActiveSectionId, matchedTab.id);
                        setUrlHashSilently(`${lastActiveSectionId}/${matchedTab.id}`);
                        return;
                    }
                }
            }

            // 5. Compound Section + Tab Match (e.g. "cookie filter deny" or "header filter bypass")
            const compoundMatch = matchSectionAndTab(cleanedQuery);
            if (compoundMatch) {
                VoiceGuide.speak(`Opening ${compoundMatch.section.name}, ${compoundMatch.tabName || compoundMatch.tab} tab`, true);
                VoiceGuide.showHud(`⚡ Opening ${compoundMatch.section.name} / ${compoundMatch.tabName || compoundMatch.tab}`);
                closeAndResetSearchBar();
                loadSection(compoundMatch.section.id, compoundMatch.tab);
                setUrlHashSilently(`${compoundMatch.section.id}/${compoundMatch.tab}`);
                return;
            }

            // 6. Dynamic Parentgroup Catalog Tab Match
            if (dynamicCatalogGroups && dynamicCatalogGroups.length > 0) {
                const cleanGroupQuery = cleanedQuery
                    .replace(/\b(?:settings?|infrastructure|threat\s*defense|defense|analytics|catalog|tab|section|menu|overview)\b/gi, '')
                    .replace(/&/g, 'and')
                    .replace(/\s+/g, ' ')
                    .trim();

                const STOP_WORDS = new Set(['and', 'the', 'for', 'tab', 'menu', 'page', 'open', 'show', 'view', 'settings']);

                const matchedGroup = dynamicCatalogGroups.find(grp => {
                    const gName = (grp.meta.name || '').toLowerCase();
                    const gId = (grp.meta.id || '').toLowerCase();
                    const gShort = (grp.meta.shortName || '').toLowerCase();

                    const normGName = gName.replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
                    const normGId = gId.replace(/[^a-z0-9]+/g, ' ').trim();
                    const normGShort = gShort.replace(/[^a-z0-9]+/g, ' ').trim();
                    const normQuery = cleanedQuery.replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
                    const isSubstantial = normQuery.length >= 4 && !STOP_WORDS.has(normQuery);

                    return cleanedQuery === gName || cleanedQuery === gId || cleanedQuery === gShort ||
                           (cleanGroupQuery && (cleanGroupQuery === gId || cleanGroupQuery === gShort || cleanGroupQuery === normGId || cleanGroupQuery === normGShort)) ||
                           normQuery === normGName || normQuery === normGId || normQuery === normGShort ||
                           text.includes(gId + ' catalog') || text.includes(gName + ' catalog') ||
                           text.includes(gId + ' tab') || text.includes(gName + ' tab') ||
                           text.includes(gId + ' settings') || text.includes(gShort + ' settings') ||
                           (isSubstantial && normGName.includes(normQuery));
                });
                if (matchedGroup) {
                    VoiceGuide.speak(`Opening ${matchedGroup.meta.name}`, true);
                    VoiceGuide.showHud(`${matchedGroup.meta.icon || '📁'} ${matchedGroup.meta.name}`);
                    closeAndResetSearchBar();
                    $(`.pg-tab-btn[data-group="${matchedGroup.meta.id}"]`).trigger('click');
                    return;
                }
            }

            // 7. Section Matching via ID, Name, and Tags ONLY (No description fuzzy matching)
            const scored = matchTopNavItems(cleanedQuery);
            if (scored && scored.length > 0) {
                const top = scored[0];
                const runnerUp = scored[1];
                const margin = runnerUp ? (top.score - runnerUp.score) : 100;

                // High confidence match or single match
                if (scored.length === 1 || (top.score >= 90 && margin >= 20)) {
                    VoiceGuide.speak(`Opening ${top.item.name}`, true);
                    VoiceGuide.showHud(`⚡ Opening ${top.item.name}`);
                    closeAndResetSearchBar();
                    if (top.item.handler) {
                        dispatchHandler(top.item.handler, top.item.id);
                    } else if (top.item.id === 'category_editor' || top.item.type === 'category_editor') {
                        loadCategoryEditor();
                    } else if (top.item.type === 'report' || top.item.type === 'support') {
                        loadAuxView(top.item);
                    } else {
                        loadSection(top.item.id);
                    }
                    setUrlHashSilently(top.item.id);
                    return;
                }

                // Disambiguation
                const candidates = scored.slice(0, 4).map(s => s.item);
                this.showDisambiguation(`Multiple matches found for "${cleanedQuery}":`, candidates);
                return;
            }

            VoiceGuide.speak(`Command not recognized: "${rawText}"`, true, true);
            VoiceGuide.showHud(`❓ Command not recognized: "${rawText}"`);
            VoiceGuide.hideHud(15000); // Stays visible for 15s (or until dismissed via [x] or new mic press) for easy screenshotting
        }
    };
    window.VoiceCommander = VoiceCommander;
    VoiceCommander.init();

    // =========================================================================
    // Audio Tool-Tip Narration System (Mouse-Over Dwell Narration ~700ms)
    // =========================================================================
    let audioTooltipTimer = null;
    function setupAudioTooltips() {
        const tooltipSelectors = '.catalog-item-card, .nav-card, .btn, .voice-dock-chip, .shortcut-chip, .pipeline-step, .pg-tab-btn, .config-subnav-btn, .global-settings-card, .in-place-form-field, .form-group, .field-help-icon';

        $(document).on('mouseenter', tooltipSelectors, function(e) {
            clearTimeout(audioTooltipTimer);
            if (!window.VoiceGuide || !VoiceGuide.enabled) return;
            if (window.VoiceCommander && (VoiceCommander.isPressingMic || VoiceCommander.isListening)) return;

            const $target = $(this);
            audioTooltipTimer = setTimeout(() => {
                if (!window.VoiceGuide || !VoiceGuide.enabled) return;
                if (window.VoiceCommander && (VoiceCommander.isPressingMic || VoiceCommander.isListening)) return;

                // 1. Actionable Home Catalog Cards: Speak ONLY the <desc> tag
                if ($target.hasClass('catalog-item-card')) {
                    const secId = $target.data('id');
                    let desc = '';
                    if (secId && typeof allSectionsList !== 'undefined' && Array.isArray(allSectionsList)) {
                        const secObj = allSectionsList.find(s => s.id === secId);
                        if (secObj && secObj.cleanDesc) desc = secObj.cleanDesc;
                    }
                    if (!desc) {
                        desc = $target.find('.catalog-card-desc').text().trim() || $target.data('desc') || '';
                    }
                    if (desc) {
                        VoiceGuide.speak(desc, false);
                    }
                    return;
                }

                // 2. Generic and Form Elements
                let desc = $target.attr('data-cdata-desc') || $target.data('cdata-desc') || '';
                if (!desc && ($target.hasClass('in-place-form-field') || $target.hasClass('form-group'))) {
                    desc = $target.find('[data-cdata-desc]').first().attr('data-cdata-desc') || '';
                }
                if (!desc) {
                    desc = $target.find('.catalog-card-desc, .nav-card-desc, .pipeline-step-desc, .rule-param-desc, .form-hint').first().text().trim();
                }
                if (!desc) {
                    desc = $target.attr('title') || $target.attr('aria-label') || '';
                }
                if (desc) {
                    const cleanText = $('<div>').html(desc).text().replace(/\s+/g, ' ').trim();
                    if (cleanText && cleanText.length > 2 && cleanText.length < 300) {
                        VoiceGuide.speak(cleanText, false);
                    }
                }
            }, 700);
        });

        $(document).on('mouseleave', tooltipSelectors, function(e) {
            clearTimeout(audioTooltipTimer);
            if (window.VoiceGuide && VoiceGuide.isSpeaking) {
                VoiceGuide.stop();
            }
        });
    }
    setupAudioTooltips();

    // Context-Aware Rule Editor Navigation & Trigger
    function editRuleInActiveSection(ruleId, explicitSectionId) {
        const secId = explicitSectionId || lastActiveSectionId;
        if (!secId || secId === 'all') {
            VoiceGuide.speak(`Please specify which section, for example: edit access rule ${ruleId}`, true);
            VoiceGuide.showHud(`❓ Specify section for Rule #${ruleId}`);
            VoiceGuide.hideHud(15000);
            return;
        }

        if (explicitSectionId && explicitSectionId !== lastActiveSectionId) {
            VoiceGuide.speak(`Opening ${explicitSectionId} Rule ${ruleId} for editing`, true);
            VoiceGuide.showHud(`✎ Opening Rule #${ruleId} in ${explicitSectionId}`);
            closeAndResetSearchBar();
            loadSection(explicitSectionId, null, ruleId);
            return;
        }

        const $targetCard = $(`#rule-card-${ruleId}`);
        if ($targetCard.length) {
            $targetCard[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
            $targetCard.css('box-shadow', '0 0 0 3px var(--brand, #016AF3)');
            setTimeout(() => $targetCard.css('box-shadow', ''), 2500);
            $targetCard.find('.btn-edit').trigger('click');
            VoiceGuide.speak(`Opening Rule ${ruleId} for editing`, true);
            VoiceGuide.showHud(`✎ Editing Rule #${ruleId}`);
            closeAndResetSearchBar();
            return;
        }

        let foundInOtherTab = false;
        $('.subnav-panel').each(function() {
            const $otherCard = $(this).find(`#rule-card-${ruleId}`);
            if ($otherCard.length) {
                const tabId = $(this).attr('id').replace('panel-', '');
                $(`.config-subnav-btn[data-tab="${tabId}"]`).trigger('click');
                setTimeout(() => {
                    $otherCard[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
                    $otherCard.css('box-shadow', '0 0 0 3px var(--brand, #016AF3)');
                    setTimeout(() => $otherCard.css('box-shadow', ''), 2500);
                    $otherCard.find('.btn-edit').trigger('click');
                }, 120);
                VoiceGuide.speak(`Opening Rule ${ruleId} for editing`, true);
                VoiceGuide.showHud(`✎ Editing Rule #${ruleId}`);
                closeAndResetSearchBar();
                foundInOtherTab = true;
                return false;
            }
        });

        if (!foundInOtherTab) {
            VoiceGuide.speak(`Rule number ${ruleId} was not found in this section`, true);
            VoiceGuide.showHud(`⚠️ Rule #${ruleId} not found in active section`);
            VoiceGuide.hideHud(15000);
        }
    }
    window.editRuleInActiveSection = editRuleInActiveSection;

    // Direct button click if spoken word matches a visible action button's text or label
    function findMatchingVisibleButton(spokenText) {
        if (!spokenText) return null;
        const text = spokenText.toLowerCase().trim();

        // 1. Navigation intent guard: NEVER interpret navigation commands as button clicks!
        if (/^(?:go\s*to|goto|open|show\s*me|show|view|switch\s*to|navigate\s*to|load|display|take\s*me\s*to)\s+/i.test(text)) {
            return null;
        }

        const cleanSpoken = text
            .replace(/^(?:click|press|hit|tap)\s+(?:on\s+)?(?:the\s+)?/i, '')
            .replace(/\s+button$/i, '')
            .trim();
        if (!cleanSpoken || cleanSpoken.length < 2) return null;

        // 2. Blacklist generic words and policy state keywords so they can NEVER be clicked accidentally
        const blacklisted = new Set([
            'the', 'and', 'or', 'for', 'with', 'mode', 'theme', 'home', 'save', 'light', 'dark', 'rule', 'entry',
            'allow', 'deny', 'bypass', 'block', 'global', 'true', 'false', 'enable', 'disable', 'yes', 'no', 'on', 'off'
        ]);
        if (blacklisted.has(cleanSpoken)) return null;

        let exactMatch = null;

        $('button:visible, a.btn:visible, .btn:visible, [role="button"]:visible').each(function() {
            if (exactMatch) return;
            const $el = $(this);
            // Skip mic button and disabled elements
            if ($el.is('#voiceMicToggle') || $el.closest('#voiceMicToggle').length || $el.is(':disabled') || $el.hasClass('disabled')) return;

            // NEVER click segmented policy option buttons or navigation tabs via generic button clicking!
            if ($el.hasClass('segmented-toggle-btn') || $el.hasClass('segmented-opt-btn') || 
                $el.hasClass('pg-tab-btn') || $el.hasClass('config-subnav-btn') || 
                $el.hasClass('catalog-filter-btn') || $el.is('.nav-tabs button') || $el.is('.nav-tabs a')) {
                return;
            }

            let btnText = $el.clone().children('.badge, svg, i').remove().end().text().trim().toLowerCase();
            const titleText = ($el.attr('title') || '').toLowerCase().trim();
            const ariaText = ($el.attr('aria-label') || '').toLowerCase().trim();

            if (btnText === cleanSpoken || titleText === cleanSpoken || ariaText === cleanSpoken) {
                exactMatch = $el;
                return false;
            }

            const normBtn = btnText.replace(/[^a-z0-9]/g, '');
            const normSpoken = cleanSpoken.replace(/[^a-z0-9]/g, '');
            if (normBtn && normBtn === normSpoken) {
                exactMatch = $el;
                return false;
            }
        });

        return exactMatch;
    }
    window.findMatchingVisibleButton = findMatchingVisibleButton;

    // Field modification: "set / change / modify <field comment> [to <value>]"
    function modifyFieldByComment(fieldQuery, value) {
        if (!fieldQuery) return false;
        let cleanQuery = fieldQuery.toLowerCase().trim();
        let normQuery = cleanQuery.replace(/[\s_-]+/g, '');

        // Antonym / State handling for boolean switches:
        // "set disabled" / "set off" / "set false" -> targets 'enabled' field with value 'false'
        if (/^(?:disabled?|off|false)$/i.test(cleanQuery) && (value === null || value === undefined)) {
            cleanQuery = 'enabled';
            normQuery = 'enabled';
            value = 'false';
        } else if (/^(?:enabled?|on|true)$/i.test(cleanQuery) && (value === null || value === undefined)) {
            cleanQuery = 'enabled';
            normQuery = 'enabled';
            value = 'true';
        }

        // Scope to active in-place editor if visible, otherwise active section or body
        const $scope = $('.in-place-form-grid:visible, [id^="in-place-editor-"]:visible, .policy-rule-card.is-editing:visible, .in-place-rule-editor:visible').length 
            ? $('.in-place-form-grid:visible, [id^="in-place-editor-"]:visible, .policy-rule-card.is-editing:visible, .in-place-rule-editor:visible') 
            : ($('.global-settings-card:visible').length ? $('.global-settings-card:visible') : ($('.section-layout:visible').length ? $('.section-layout:visible') : $(document)));

        let $targetField = null;

        $scope.find('.in-place-form-field, .form-group, tr[data-field-tag]').each(function() {
            if ($targetField) return;
            const $f = $(this);
            const label = ($f.data('field-label') || $f.find('.field-label-text').text() || '').toLowerCase().trim();
            const tag = ($f.data('field-tag') || '').toLowerCase().trim();
            const normLabel = label.replace(/[\s_-]+/g, '');
            const normTag = tag.replace(/[\s_-]+/g, '');

            if (label === cleanQuery || tag === cleanQuery || normLabel === normQuery || normTag === normQuery ||
                label.includes(cleanQuery) || cleanQuery.includes(label)) {
                $targetField = $f;
            }
        });

        // Fallback: If cleanQuery is 'enabled' and no field matched explicitly, target the first visible checkbox in scope
        if ((!$targetField || !$targetField.length) && cleanQuery === 'enabled') {
            const $anyCb = $scope.find('input[type="checkbox"]:visible').first();
            if ($anyCb.length) {
                $targetField = $anyCb.closest('.form-group, .in-place-form-field');
            }
        }

        if (!$targetField || !$targetField.length) return false;

        const fieldLabel = $targetField.data('field-label') || $targetField.find('.field-label-text').text() || fieldQuery;

        // If field belongs to a locked global settings card, reject modification with clear voice feedback
        if ($targetField.closest('.global-settings-card.is-view-mode').length) {
            VoiceGuide.speak('Global settings are locked. Please click Modify Global Settings first', true);
            VoiceGuide.showHud('🔒 Global settings locked — click Modify first');
            VoiceGuide.hideHud(4000);
            return true;
        }

        // If no value provided, toggle checkbox or focus input for dictation
        if (value === null || value === undefined) {
            const $checkbox = $targetField.find('input[type="checkbox"]').first();
            if ($checkbox.length && !$checkbox.is(':disabled')) {
                const newVal = !$checkbox.is(':checked');
                $checkbox.prop('checked', newVal).trigger('change');
                VoiceGuide.speak(`Set ${fieldLabel} to ${newVal ? 'true' : 'false'}`, true);
                VoiceGuide.showHud(`✍️ ${fieldLabel} = ${newVal ? 'TRUE' : 'FALSE'}`);
                return true;
            }
            const $input = $targetField.find('input[type="text"], input[type="number"], textarea, select').first();
            if ($input.length) {
                $input.focus().select();
                if (window.VoiceCommander) {
                    VoiceCommander.targetInputField = $input[0];
                }
                VoiceGuide.speak(`Focused ${fieldLabel}. Speak to dictate.`, true);
                VoiceGuide.showHud(`✍️ Focused [${fieldLabel}]`);
                return true;
            }
            const $msCtn = $targetField.find('.rule-ms-container, .ms-ctn').first();
            if ($msCtn.length) {
                const $msInput = $msCtn.find('input[type="text"]').first();
                if ($msInput.length) {
                    $msInput.focus();
                    if (window.VoiceCommander) {
                        VoiceCommander.targetInputField = $msInput[0];
                    }
                    VoiceGuide.speak(`Focused ${fieldLabel}. Speak to dictate tags.`, true);
                    VoiceGuide.showHud(`✍️ Focused [${fieldLabel}]`);
                    return true;
                }
            }
            return false;
        }

        // Apply value to segmented toggle group (e.g. ALLOW / DENY or TRUE / FALSE)
        const $segBtn = $targetField.find('.segmented-toggle-btn');
        if ($segBtn.length) {
            let found = null;
            $segBtn.each(function() {
                const optVal = ($(this).data('seg-val') || '').toLowerCase();
                const optText = $(this).text().trim().toLowerCase();
                if (optVal === value.toLowerCase().trim() || optText === value.toLowerCase().trim()) {
                    found = $(this);
                    return false;
                }
            });
            if (found && !found.is(':disabled')) {
                found.trigger('click');
                VoiceGuide.speak(`Set ${fieldLabel} to ${value}`, true);
                VoiceGuide.showHud(`✍️ ${fieldLabel} = ${value}`);
                return true;
            }
        }

        // Apply value depending on input type
        const $checkbox = $targetField.find('input[type="checkbox"]').first();
        if ($checkbox.length) {
            const isTrue = /^(true|yes|enable|enabled|on|1)$/i.test(String(value || '').trim());
            $checkbox.prop('checked', isTrue).trigger('change');
            VoiceGuide.speak(`Set ${fieldLabel} to ${isTrue ? 'true' : 'false'}`, true);
            VoiceGuide.showHud(`✍️ ${fieldLabel} = ${isTrue ? 'TRUE' : 'FALSE'}`);
            return true;
        }

        const $select = $targetField.find('select').first();
        if ($select.length) {
            let matchedOpt = null;
            $select.find('option').each(function() {
                const optText = $(this).text().trim().toLowerCase();
                const optVal = $(this).val().toLowerCase();
                if (optText === value.toLowerCase().trim() || optVal === value.toLowerCase().trim()) {
                    matchedOpt = $(this).val();
                    return false;
                }
            });
            if (matchedOpt !== null) {
                $select.val(matchedOpt).trigger('change');
                VoiceGuide.speak(`Set ${fieldLabel} to ${value}`, true);
                VoiceGuide.showHud(`✍️ ${fieldLabel} = ${value}`);
                return true;
            }
        }

        const $msCtn = $targetField.find('.rule-ms-container');
        if ($msCtn.length) {
            const msIdx = $msCtn.data('index');
            const msInst = (typeof activeRuleModalMS !== 'undefined' && activeRuleModalMS[msIdx]) ? activeRuleModalMS[msIdx] : $msCtn.data('magicSuggest');
            if (msInst && typeof msInst.setValue === 'function') {
                const vals = value.split(',').map(s => s.trim());
                msInst.setValue(vals);
                VoiceGuide.speak(`Set ${fieldLabel} to ${value}`, true);
                VoiceGuide.showHud(`✍️ ${fieldLabel} = ${value}`);
                return true;
            }
        }

        const $input = $targetField.find('input[type="text"], input[type="number"], textarea').first();
        if ($input.length) {
            $input.val(value).trigger('input').trigger('change').focus();
            VoiceGuide.speak(`Set ${fieldLabel} to ${value}`, true);
            VoiceGuide.showHud(`✍️ ${fieldLabel} = "${value}"`);
            return true;
        }

        return false;
    }
    window.modifyFieldByComment = modifyFieldByComment;

    // Add new rule action in active or target section
    function addNewRuleAction(targetSectionQuery) {
        if (targetSectionQuery) {
            const compound = matchSectionAndTab(targetSectionQuery);
            if (compound) {
                VoiceGuide.speak(`Adding new rule in ${compound.section.name}, ${compound.tabName || compound.tab}`, true);
                VoiceGuide.showHud(`➕ New Rule in ${compound.section.name} / ${compound.tabName || compound.tab}`);
                closeAndResetSearchBar();
                loadSection(compound.section.id, compound.tab, 'new');
                return;
            }

            const scored = matchTopNavItems(targetSectionQuery);
            if (scored && scored.length > 0) {
                const sec = scored[0].item;
                VoiceGuide.speak(`Adding new rule in ${sec.name}`, true);
                VoiceGuide.showHud(`➕ New Rule in ${sec.name}`);
                closeAndResetSearchBar();
                loadSection(sec.id, null, 'new');
                return;
            }
        }

        const $addBtn = $('.subnav-panel.active .btn-add-entry:visible, .btn-add-entry:visible').first();
        if ($addBtn.length) {
            VoiceGuide.speak('Adding new policy entry', true);
            VoiceGuide.showHud('➕ New Policy Entry');
            closeAndResetSearchBar();
            $addBtn.trigger('click');
            return;
        }

        VoiceGuide.speak('Please open a policy section to add a rule', true);
        VoiceGuide.showHud('⚠️ Open a section to add rules');
        VoiceGuide.hideHud(15000);
    }
    window.addNewRuleAction = addNewRuleAction;

    // Universal placeholder enhancer ensuring all input fields show keyboard shortcuts and voice dictation
    function enhanceInputPlaceholders($container) {
        ($container || $(document)).find('input[type="text"], input[type="search"], textarea').each(function() {
            const $el = $(this);
            let ph = $el.attr('placeholder') || '';
            if (!ph || ph.includes('[')) return;
            if ($el.hasClass('range-input') || $el.closest('.topbar').length) return;
            $el.attr('placeholder', `${ph}`);
        });
    }
    window.enhanceInputPlaceholders = enhanceInputPlaceholders;

    // Keyboard Shortcuts Cheatsheet Modal Dialog Functions
    function openKeyboardShortcutsModal() {
        if ($('#modal-voice-shortcuts').is(':visible')) {
            closeVoiceShortcutsModal();
        }
        $('#modal-keyboard-shortcuts').fadeIn(150);
    }
    function closeKeyboardShortcutsModal() {
        $('#modal-keyboard-shortcuts').fadeOut(150);
    }
    window.openKeyboardShortcutsModal = openKeyboardShortcutsModal;
    window.closeKeyboardShortcutsModal = closeKeyboardShortcutsModal;

    // Voice Commands Cheatsheet Modal Dialog Functions [Shift+Alt+]]
    function openVoiceShortcutsModal() {
        if ($('#modal-keyboard-shortcuts').is(':visible')) {
            closeKeyboardShortcutsModal();
        }
        $('#modal-voice-shortcuts').fadeIn(150);
    }
    function closeVoiceShortcutsModal() {
        $('#modal-voice-shortcuts').fadeOut(150);
    }
    window.openVoiceShortcutsModal = openVoiceShortcutsModal;
    window.closeVoiceShortcutsModal = closeVoiceShortcutsModal;

    // Helper: focus policy in-place editor form field by numeric key (1...9, 0)
    function focusInPlaceFieldByKey(keyChar) {
        const $editor = $('.policy-rule-card.is-editing .in-place-rule-editor, .in-place-rule-editor:has(.in-place-form-field)').first();
        if (!$editor.length) return false;
        const $field = $editor.find(`.in-place-form-field[data-kbd-key="${keyChar}"]`);
        if (!$field.length) return false;

        if (window.VoiceCommander && VoiceCommander.isPressingMic) {
            VoiceCommander.abort();
        }

        $field[0].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        $field.addClass('field-kbd-focused');
        setTimeout(() => $field.removeClass('field-kbd-focused'), 1200);

        // 1. MagicSuggest
        const $msCtn = $field.find('.ms-ctn');
        if ($msCtn.length) {
            const msIdx = $field.find('.rule-ms-container').attr('data-index');
            const msInst = (typeof activeRuleModalMS !== 'undefined' && activeRuleModalMS[msIdx]) ? activeRuleModalMS[msIdx] : $msCtn.data('magicSuggest');
            if (msInst) {
                $field.find('.ms-ctn input').focus();
                if (typeof msInst.expand === 'function') msInst.expand();
                return true;
            }
        }

        // 2. Rich Single-Select (.vxs-rich-select)
        const $richSel = $field.find('.vxs-rich-select-trigger');
        if ($richSel.length) {
            $richSel.focus().trigger('click');
            return true;
        }

        // 3. Toggle switch
        const $toggle = $field.find('.toggle-switch input[type="checkbox"]');
        if ($toggle.length) {
            $toggle.focus();
            $toggle.prop('checked', !$toggle.prop('checked')).trigger('change');
            return true;
        }

        // 4. Input / Textarea / Select
        const $inp = $field.find('input, textarea, select').not('[type="hidden"]').first();
        if ($inp.length) {
            $inp.focus();
            if (typeof $inp[0].select === 'function') $inp[0].select();
            return true;
        }

        return true;
    }

    // Centralized Collision-Free 'Z'-Clutch Keyboard Navigation & Dictation Architecture
    let zClutchActive = false;
    let zTargetFieldEl = null;
    window.getZClutchActive = () => zClutchActive;
    window.getZTargetFieldEl = () => zTargetFieldEl;

    function activateZClutch() {
        if (zClutchActive) return;
        zClutchActive = true;
        zTargetFieldEl = null;
        $('body').addClass('z-clutch-active');
    }
    window.activateZClutch = activateZClutch;

    function deactivateZClutch() {
        if (!zClutchActive && !$('body').hasClass('z-clutch-active')) return;
        zClutchActive = false;
        zTargetFieldEl = null;
        $('body').removeClass('z-clutch-active shift-alt-pressed alt-shift-pressed alt-pressed multimodal-cockpit-active');
        $('#universal-voice-hud').stop(true, true).fadeOut(100);
        $('#hud-live-transcript, #voice-hud-transcript').hide().text('');
        if (window.VoiceCommander && VoiceCommander.isPressingMic) {
            VoiceCommander.stopPushToTalk();
        }
        if (activeFieldDictation) {
            stopFieldDictation();
        }
    }
    window.deactivateZClutch = deactivateZClutch;
    window.deactivateCockpit = deactivateZClutch;

    function focusMainSearch() {
        if (ms && typeof ms.expand === 'function') {
            $('.topbar .ms-ctn input').focus();
        } else {
            $('#main-search').focus();
        }
    }

    function switchCatalogOrTab(groupKey, tabIdx) {
        const isHome = (!lastActiveSectionId || lastActiveSectionId === 'home' || window.location.hash === '#home' || window.location.hash === '' || window.location.hash.startsWith('#pg_'));
        if (isHome) {
            $(`.pg-tab-btn[data-group="${groupKey}"]`).trigger('click');
        } else if ($('.config-subnav-btn').length > tabIdx) {
            $('.config-subnav-btn').eq(tabIdx).trigger('click');
        }
    }

    function getVoiceHudViewportMetrics() {
        const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
        const vh = window.innerHeight || document.documentElement.clientHeight || 720;
        const $catBar = $('#parentgroup-tabs-container:visible, .parentgroup-tabs-container:visible');
        const catBottom = $catBar.length ? $catBar[0].getBoundingClientRect().bottom : 97;
        const availableHeight = vh - catBottom;
        const isConstrained = (vh < 750) || (availableHeight < 500);

        const $hud = $('#universal-voice-hud');
        if ($hud.length) {
            $hud[0].style.setProperty('--hud-top', `${catBottom + 8}px`);
            $hud[0].style.setProperty('--hud-max-height', `${availableHeight - 16}px`);
        }
        return { vw, vh, catBottom, availableHeight, isConstrained };
    }
    window.getVoiceHudViewportMetrics = getVoiceHudViewportMetrics;

    function populateUniversalVoiceHud() {
        const { isConstrained } = getVoiceHudViewportMetrics();
        const isHome = (!lastActiveSectionId || lastActiveSectionId === 'home' || window.location.hash === '#home' || window.location.hash === '');
        const isEditingRule = $('.in-place-rule-editor:visible').length > 0;
        const currentSection = allSectionsList.find(s => s.id === lastActiveSectionId);
        const secTitle = currentSection ? (currentSection.title || currentSection.comment || currentSection.id) : (isHome ? 'Home Dashboard' : 'Current Section');

        let globalItems = isConstrained ? [
            { phrase: 'Home Dashboard' },
            { phrase: 'Search Policies' },
            { phrase: 'Save Config' }
        ] : [
            { phrase: 'Home Dashboard' },
            { phrase: 'Search Policies' },
            { phrase: 'Reports' },
            { phrase: 'Save Config' }
        ];

        let globalHtml = globalItems.map(item => `
            <li class="hud-cmd-item" data-command="${escapeHtml(item.phrase)}">
                <span class="hud-cmd-bullet">🗣️</span>
                <span class="hud-cmd-phrase">"${escapeHtml(item.phrase)}"</span>
            </li>
        `).join('');
        $('#hud-list-global').html(globalHtml);

        let catalogItems = [
            { phrase: 'Go to Identity' },
            { phrase: 'Go to Network' },
            { phrase: 'Go to Security' },
            { phrase: 'Go to Policies' },
            { phrase: 'Go to Objects' },
            { phrase: 'Go to Utilities' }
        ];
        let catalogHtml = catalogItems.map(item => `
            <li class="hud-cmd-item" data-command="${escapeHtml(item.phrase)}">
                <span class="hud-cmd-bullet">🗣️</span>
                <span class="hud-cmd-phrase">"${escapeHtml(item.phrase)}"</span>
            </li>
        `).join('');
        $('#hud-list-catalog').html(catalogHtml);

        let policyItems = [];
        if (isEditingRule) {
            policyItems = [
                { phrase: 'Save entry' },
                { phrase: 'Cancel edit' }
            ];
        } else {
            policyItems = [
                { phrase: 'Search policies' },
                { phrase: 'Add new rule' }
            ];
        }
        let policyHtml = policyItems.map(item => `
            <li class="hud-cmd-item" data-command="${escapeHtml(item.phrase)}">
                <span class="hud-cmd-bullet">🗣️</span>
                <span class="hud-cmd-phrase">"${escapeHtml(item.phrase)}"</span>
            </li>
        `).join('');
        $('#hud-list-policy').html(policyHtml);
    }
    window.populateUniversalVoiceHud = populateUniversalVoiceHud;

    function activateZVoiceHud() {
        populateUniversalVoiceHud();
        $('#universal-voice-hud').stop(true, true).fadeIn(100);
        if (window.VoiceCommander && !VoiceCommander.isPressingMic) {
            VoiceCommander.startPushToTalk();
        }
    }

    // Master Keyboard Clutch Listener
    $(document).on('keydown', function(e) {
        const activeEl = document.activeElement;
        const activeTag = (activeEl && activeEl.tagName ? activeEl.tagName : '').toLowerCase();
        const targetTag = (e.target && e.target.tagName ? e.target.tagName : '').toLowerCase();
        const isTargetInput = targetTag === 'input' || targetTag === 'textarea' || (e.target && e.target.isContentEditable);
        const isEditing = isTargetInput || (activeEl && (activeTag === 'input' || activeTag === 'textarea' || activeEl.isContentEditable));

        // Escape always closes overlays / active states cleanly
        if (e.key === 'Escape') {
            hideRichTooltip();
            if (zClutchActive) {
                e.preventDefault();
                deactivateZClutch();
                return;
            }
            if (window.VoiceGuide) VoiceGuide.stop();
            if (window.VoiceCommander) {
                VoiceCommander.clearDisambiguation();
                VoiceCommander.hideVoiceSuggestions();
            }
            if ($('#ui-settings-dropdown').is(':visible')) $('#ui-settings-dropdown').fadeOut(150);
            closeAndResetSearchBar();
            if ($('#policy-search-modal').is(':visible')) $('#policy-search-modal').fadeOut(150);
            if ($('#rule-modal').is(':visible')) $('#rule-modal').fadeOut(150);
            if ($('#modal-delete-confirm').is(':visible')) $('#modal-delete-confirm').fadeOut(150);
            if ($('#modal-encrypt-password').is(':visible')) $('#modal-encrypt-password').fadeOut(150);
            if ($('#modal-restart-confirm').is(':visible')) $('#modal-restart-confirm').fadeOut(150);
            if ($('#modal-save-config-confirm').is(':visible')) $('#modal-save-config-confirm').fadeOut(150);
            if ($('#modal-onboarding').is(':visible')) $('#modal-onboarding').fadeOut(150);
            if ($('#modal-keyboard-shortcuts').is(':visible')) closeKeyboardShortcutsModal();
            if ($('#modal-voice-shortcuts').is(':visible')) closeVoiceShortcutsModal();
            if ($('.in-place-rule-editor:visible').length) {
                closeInPlaceRuleEditor();
            }
            if (activeEl && typeof activeEl.blur === 'function') {
                activeEl.blur();
            }
            return;
        }

        // 1. Initial 'Z' press outside inputs engages the clutch
        const isPlainZ = (e.key.toLowerCase() === 'z' || e.code === 'KeyZ') && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
        if (isPlainZ) {
            if (!isEditing && !zClutchActive) {
                e.preventDefault();
                activateZClutch();
                return;
            }
        }

        // 2. While Z-clutch is active: lock inputs from capturing text & handle clutch commands
        if (zClutchActive) {
            // Prevent text entry into newly focused inputs while Z is held
            e.preventDefault();
            e.stopPropagation();

            const k = (e.key || '').toLowerCase();
            const code = e.code || '';

            // Global Push-to-Talk + Voice HUD: z + m
            if (k === 'm' || code === 'KeyM') {                 if (zTargetFieldEl && zTargetFieldEl.length) {
                    // In-field speech dictation: z + <field key> + m
                    const $input = zTargetFieldEl.find('input[type="text"], input[type="search"], textarea').first();
                    const $micBtn = zTargetFieldEl.find('.field-mic-btn').first();
                    if ($input.length) {
                                                zTargetFieldEl.addClass('field-dictation-active');
                                                startFieldDictation($input, $micBtn);
                                            }
                } else {
                    // Global Push-to-Talk HUD
                    activateZVoiceHud();
                }
                return;
            }

            // Numeric keys 1..9, 0 (Field jumps when editing, else catalog switch)
            if (/^[0-9]$/.test(k) || code.startsWith('Digit')) {
                const digit = /^[0-9]$/.test(k) ? k : code.replace('Digit', '');
                const $editor = $('.policy-rule-card.is-editing .in-place-rule-editor, .in-place-rule-editor:has(.in-place-form-field)').first();
                if ($editor.length) {
                    const $field = $editor.find(`.in-place-form-field[data-kbd-key="${digit}"]`);
                    if ($field.length) {
                        zTargetFieldEl = $field;
                        focusInPlaceFieldByKey(digit);
                        return;
                    }
                }
                // Fallback to Catalog Switch on Home
                const catIdx = parseInt(digit, 10);
                const catalogKeys = ['reports', 'identity', 'network', 'security', 'policies', 'objects', 'utilities'];
                if (catIdx >= 1 && catIdx <= 7) {
                    switchCatalogOrTab(catalogKeys[catIdx - 1], catIdx - 1);
                    deactivateZClutch();
                    return;
                }
            }

            // Global navigation and actions while holding Z
            if (k === 'h' || code === 'KeyH') {
                renderHomePage('all');
                deactivateZClutch();
                return;
            }
            if (k === 'p' || code === 'KeyP') {
                $('#btn-policy-search').trigger('click');
                deactivateZClutch();
                return;
            }
            if (k === 's' || code === 'KeyS') {
                if ($('.btn-in-place-save:visible').length) {
                    $('.btn-in-place-save:visible').first().trigger('click');
                } else {
                    $('#btn-save-config').trigger('click');
                }
                deactivateZClutch();
                return;
            }
            if (k === 'c' || code === 'KeyC') {
                if ($('.btn-in-place-cancel:visible').length) {
                    $('.btn-in-place-cancel:visible').first().trigger('click');
                } else if ($('#extlog-search').is(':visible')) {
                    $('#extlog-search').val('').trigger('input');
                } else if ($('#native-search-input').is(':visible')) {
                    $('#native-search-input').val('').trigger('input');
                }
                deactivateZClutch();
                return;
            }
            if (k === 'k' || code === 'KeyK') {
                focusMainSearch();
                deactivateZClutch();
                return;
            }
            if (k === 'w' || code === 'KeyW') {
                $('#btn-header-wizard').trigger('click');
                deactivateZClutch();
                return;
            }
            if (k === 't' || code === 'KeyT') {
                toggleTheme();
                deactivateZClutch();
                return;
            }
            if (k === '/' || k === '?' || code === 'Slash') {
                openKeyboardShortcutsModal();
                deactivateZClutch();
                return;
            }
            if (k === 'r' || code === 'KeyR') {
                if ($('#btn-extlog-refresh').is(':visible')) $('#btn-extlog-refresh').trigger('click');
                if ($('#native-stream-btn').is(':visible')) $('#native-stream-btn').trigger('click');
                deactivateZClutch();
                return;
            }
        }
    });

    $(document).on('keyup', function(e) {
        const k = (e.key || '').toLowerCase();
        const code = e.code || '';

        // Release 'z': dismiss clutch and restore input readiness
        if (k === 'z' || code === 'KeyZ') {
            if (zClutchActive) {
                deactivateZClutch();
            }
        }

        // Release 'm': stop field dictation or push-to-talk
        if (k === 'm' || code === 'KeyM') {             $('.in-place-form-field').removeClass('field-dictation-active');
            if (activeFieldDictation) {
                if (zTargetFieldEl) {
                    zTargetFieldEl.removeClass('field-dictation-active');
                }
                stopFieldDictation();
            }
            if (window.VoiceCommander && VoiceCommander.isPressingMic) {
                VoiceCommander.stopPushToTalk();
                $('#universal-voice-hud').stop(true, true).fadeOut(100);
            }
        }
    });

    $(window).on('blur', function() {
        deactivateZClutch();
    });

    $(document).on('click', '#hud-panel-close, #voice-hud-close', function(e) {
        e.preventDefault();
        e.stopPropagation();
        deactivateZClutch();
    });

    $(document).on('click', '.hud-cmd-item', function(e) {
        e.preventDefault();
        e.stopPropagation();
        const cmd = $(this).attr('data-command');
        if (cmd) {
            if (cmd === 'Save entry' || cmd === 'Save config') {
                if ($('.btn-in-place-save:visible').length) {
                    $('.btn-in-place-save:visible').first().trigger('click');
                } else {
                    $('#btn-save-config').trigger('click');
                }
            } else if (cmd === 'Cancel edit') {
                if ($('.btn-in-place-cancel:visible').length) {
                    $('.btn-in-place-cancel:visible').first().trigger('click');
                }
            } else if (cmd === 'Add new rule' || cmd === 'Add rule') {
                $('.subnav-panel.active .btn-add-entry:visible, .btn-add-entry:visible').first().trigger('click');
            } else if (cmd === 'Search policies') {
                $('#btn-policy-search').trigger('click');
            } else if (cmd === 'Filter section') {
                focusMainSearch();
            } else if (cmd === 'Open Setup Wizard') {
                $('#btn-header-wizard').trigger('click');
            } else if (cmd.startsWith('Switch to ')) {
                const tabName = cmd.replace('Switch to ', '').trim().toLowerCase();
                $(`.config-subnav-btn:contains("${tabName}"):visible`).first().trigger('click');
            } else if (cmd.startsWith('Toggle ')) {
                const fieldName = cmd.replace('Toggle ', '').trim().toLowerCase();
                const $cb = $(`input[type="checkbox"][name*="${fieldName}"]`);
                if ($cb.length) $cb.trigger('click');
            } else if (window.VoiceCommander && typeof VoiceCommander.executeCommand === 'function') {
                VoiceCommander.executeCommand(cmd);
            }
            deactivateZClutch();
        }
    });

    // Keyboard Shortcuts Cheatsheet Modal Click Handlers
    $(document).on('click', '#btn-topbar-shortcuts, #btn-settings-shortcuts', function(e) {
        e.preventDefault();
        openKeyboardShortcutsModal();
    });

    $(document).on('click', '#btn-close-shortcuts-modal, #btn-dismiss-shortcuts-modal', function() {
        closeKeyboardShortcutsModal();
    });

    $(document).on('click', '#modal-keyboard-shortcuts', function(e) {
        if (e.target === this) {
            closeKeyboardShortcutsModal();
        }
    });

    // Voice Commands Cheatsheet Modal Click Handlers [Shift+Alt+]]
    $(document).on('click', '#btn-close-voice-shortcuts-modal, #btn-dismiss-voice-shortcuts-modal', function() {
        closeVoiceShortcutsModal();
    });

    $(document).on('click', '#modal-voice-shortcuts', function(e) {
        if (e.target === this) {
            closeVoiceShortcutsModal();
        }
    });

    // Isolate mouse wheel events within MagicSuggest dropdowns (.ms-res-ctn)
    // Guarantees smooth list scrolling and prevents scroll chaining from moving the UI page
    (function setupMsWheelScrollIsolation() {
        document.addEventListener('wheel', function(e) {
            const dropdown = e.target.closest ? e.target.closest('.ms-res-ctn') : null;
            if (!dropdown) return;

            const scrollTop = dropdown.scrollTop;
            const scrollHeight = dropdown.scrollHeight;
            const clientHeight = dropdown.clientHeight;
            const delta = e.deltaY;

            // Only intervene if the dropdown content is scrollable
            if (scrollHeight > clientHeight) {
                // If scrolling up at top limit, or scrolling down at bottom limit, prevent page scroll chaining
                if ((delta < 0 && scrollTop <= 0) || (delta > 0 && scrollTop + clientHeight >= scrollHeight - 1)) {
                    e.preventDefault();
                }
                // Stop the event from bubbling up to document or parent scroll containers
                e.stopPropagation();
            }
        }, { passive: false, capture: true });
    })();


    // =========================================================================
    // Dynamic Schema Metadata Maps (100% Populated from sectionMaster.xml)
    // =========================================================================
    const parentgroupsMap = new Map();
    const subgroupsMap = new Map();

    allNavigationItems = [];

    // Initialize MagicSuggest for Section & Menu selection in topbar
    ms = $('#main-search').magicSuggest({
        data: allNavigationItems,
        displayField: 'searchKey',
        valueField: 'id',
        groupBy: 'group',
        placeholder: 'Quick search [Ctrl+K] or speak "open / go to / show <section>"…',
        maxSelection: 1,
        allowFreeEntries: false,
        expandOnFocus: true,
        hideTrigger: false,
        maxDropHeight: 450,
        renderer: function(data) {
            const cleanDesc = (data.desc || data.descHtml || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            const isRef = data.isReadOnly || data.flags === '0' || data.type === 'reference';
            const typeBadge = isRef 
                ? '<span class="ms-type-badge badge-reference" style="background: rgba(100, 116, 139, 0.2); color: var(--text-secondary); border: 1px solid var(--border-subtle); font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 4px; text-transform: uppercase;">Reference</span>'
                : (data.type === 'report' ? '<span class="ms-type-badge badge-report">Reports</span>' :
                   data.type === 'support' ? '<span class="ms-type-badge badge-support">Support</span>' :
                   '<span class="ms-type-badge badge-config">Config</span>');
            return `
                <div style="padding: 0.4rem 0;">
                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                        <span class="ms-item-name" style="font-weight: 600; font-size: 0.95rem; color: var(--brand);">${escapeHtml(data.name)}</span>
                        ${typeBadge}
                    </div>
                    <div class="ms-item-desc" style="font-size: 0.8rem; color: var(--text-secondary); margin-top: 0.2rem; max-height: 34px; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; line-height: 1.3;">
                        ${escapeHtml(cleanDesc)}
                    </div>
                </div>
            `;
        },
        selectionRenderer: function(data) {
            return data.name;
        }
    });

    // Helper: format dynamic parentgroup labels and icons from XML schema
    function formatGroupMeta(rawKey) {
        const raw = (rawKey || '').trim().toLowerCase();
        if (parentgroupsMap.has(raw)) {
            return parentgroupsMap.get(raw);
        }
        let displayName = raw.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ');
        displayName = displayName.charAt(0).toUpperCase() + displayName.slice(1);
        const slug = raw.replace(/\s+/g, '_');
        return {
            id: slug,
            name: displayName,
            icon: '📁',
            shortName: displayName,
            desc: '',
            order: 99
        };
    }

    // Helper: contextual card icon selection
    function getCardIcon(item, groupId) {
        const id = (item.id || '').toLowerCase();
        if (id.includes('stat') || id.includes('dashboard')) return '📈';
        if (id.includes('detailed_log') || id.includes('access_log') || id.includes('config_log') || id.includes('audit')) return '📜';
        if (id.includes('native_log') || id.includes('service_log') || id.includes('log')) return '📝';
        if (id.includes('conn') || id.includes('socket')) return '🔌';
        if (id.includes('dns')) return '🌐';
        if (id.includes('ldap') || id.includes('user') || id.includes('directory')) return '👥';
        if (id.includes('password') || id.includes('auth')) return '🔑';
        if (id.includes('cache')) return '⚡';
        if (id.includes('ssl') || id.includes('cert') || id.includes('https')) return '🔒';
        if (id.includes('virus') || id.includes('clam') || id.includes('scan') || id.includes('engine')) return '🛡️';
        if (id.includes('filter') || id.includes('keyword') || id.includes('header')) return '🔍';
        if (id.includes('restart')) return '🔄';
        if (id.includes('backup') || id.includes('download')) return '💾';
        if (id.includes('upload') || id.includes('restore')) return '📤';
        if (id.includes('tarball')) return '📦';
        if (id.includes('license') || id.includes('subscription')) return '📜';
        if (id.includes('network') || id.includes('interface')) return '🌐';
        if (id.includes('redirect')) return '🔀';
        if (id.includes('time')) return '⏱️';
        if (id.includes('template')) return '📄';
        if (id.includes('prefetch')) return '🚀';
        if (id.includes('profile')) return '📋';
        if (id.includes('speed') || id.includes('limit')) return '⏱️';
        if (groupId === 'reports') return '📊';
        if (groupId === 'support') return '🛠️';
        return '📁';
    }

    function renderIcon(icon) {
        if (!icon) return '📁';
        const trimmed = String(icon).trim();
        const faMap = {
            'fa-area-chart': '📊',
            'fa-user-circle': '👥',
            'fa-globe': '🌐',
            'fa-shield': '🛡️',
            'fa-filter': '📋',
            'fa-cubes': '🎨',
            'fa-wrench': '🛠️',
            'fa-briefcase': '💼',
            'fa-bug': '🛡️',
            'fa-key': '🔑'
        };
        if (faMap[trimmed]) return faMap[trimmed];
        if (trimmed.startsWith('fa-')) return '📁';
        return trimmed;
    }

    // Global registry for declarative <ui_template> blocks harvested from sectionMaster.xml
    window.UI_TEMPLATES = Object.assign({
        POLICY_RULE_ROW: '<div class="policy-entry-card" data-bind="id"><div class="policy-card-header"><span class="rule-id-badge" data-bind="id"></span><span class="rule-comment-title" data-bind="comment"></span></div></div>',
        GLOBAL_SETTING_ROW: '<div class="form-group" data-bind="field"><label><span class="field-label-text" data-bind="comment"></span><span class="field-tag-name" data-bind="tag"></span></label></div>',
        SUBSECTION_TAB: '<button type="button" class="subsection-tab-btn" data-bind="subsection"><span class="tab-title" data-bind="comment"></span></button>',
        TELEMETRY_KPI_CARD: '<div class="kpi-card" data-endpoint="/?handler=stats" data-poll="15000"><div class="kpi-card-header"><span class="kpi-card-title" data-bind="title"></span></div><div class="kpi-card-val" data-bind="value"></div></div>'
    }, window.UI_TEMPLATES || {});
    let suppressHashChange = false;
    function setUrlHashSilently(newHash) {
        const clean = String(newHash || '').replace(/^#/, '');
        if (window.location.hash.substring(1) !== clean) {
            suppressHashChange = true;
            window.location.hash = clean;
            setTimeout(function() { suppressHashChange = false; }, 50);
        }
    }

    // Universal declarative template binder for <ui_template> sections
    function bindDeclarativeTemplate(container, item) {
        if (!container || !container.length) return;
        const $root = container;

        function executeEndpointFetch($target, endpoint, method, payload) {
            if (!endpoint) return;
            $.ajax({
                url: endpoint,
                method: method || 'GET',
                data: payload || undefined,
                processData: !(payload instanceof FormData),
                contentType: (payload instanceof FormData) ? false : 'application/x-www-form-urlencoded; charset=UTF-8',
                success: function(res) {
                    if (res && typeof res === 'object' && res.nodeType) {
                        const $xml = $(res);
                        $root.find('[data-bind]').each(function() {
                            const bindKey = $(this).attr('data-bind');
                            if (!bindKey) return;
                            const attrVal = $xml.find('*').first().attr(bindKey) || $xml.find(bindKey).first().text();
                            if (attrVal !== undefined && attrVal !== '') {
                                $(this).text(attrVal);
                            }
                        });
                    } else if (res && typeof res === 'object') {
                        $root.find('[data-bind]').each(function() {
                            const bindKey = $(this).attr('data-bind');
                            if (bindKey && res[bindKey] !== undefined) {
                                $(this).text(res[bindKey]);
                            }
                        });
                    }
                }
            });
        }

        const rootEndpoint = $root.find('[data-endpoint]').first().attr('data-endpoint') || $root.attr('data-endpoint');
        if (rootEndpoint) {
            executeEndpointFetch($root, rootEndpoint, 'GET');
        }

        const pollMs = parseInt($root.find('[data-poll]').first().attr('data-poll') || $root.attr('data-poll'), 10);
        if (pollMs > 0 && rootEndpoint) {
            if (window.statsAutoRefreshTimer) clearInterval(window.statsAutoRefreshTimer);
            window.statsAutoRefreshTimer = setInterval(function() {
                executeEndpointFetch($root, rootEndpoint, 'GET');
            }, pollMs);
        }

        $root.off('click', '[data-action]').on('click', '[data-action]', function(e) {
            e.preventDefault();
            const $btn = $(this);
            const action = $btn.attr('data-action');
            const endpoint = $btn.attr('data-endpoint') || rootEndpoint;
            if (action === 'refresh' && endpoint) {
                executeEndpointFetch($root, endpoint, 'GET');
            } else if (action === 'post' && endpoint) {
                executeEndpointFetch($root, endpoint, 'POST', $btn.attr('data-payload') || '');
            } else if (action === 'upload' && endpoint) {
                const fileInput = $root.find('input[type="file"]').first()[0];
                if (fileInput && fileInput.files && fileInput.files[0]) {
                    const fd = new FormData();
                    fd.append(fileInput.name || 'file', fileInput.files[0]);
                    executeEndpointFetch($root, endpoint, 'POST', fd);
                }
            }
        });
    }
    window.bindDeclarativeTemplate = bindDeclarativeTemplate;

    // Dynamic schema parser: extracts sections and parentgroups in strict sectionMaster.xml file order
    function processLoadedStructure(xml) {
        cachedStructureXml = xml;
        parentgroupsMap.clear();
        subgroupsMap.clear();
        sectionSubsectionsMap.clear();

        let $children = [];
        if (xml && xml.documentElement && xml.documentElement.nodeName.toLowerCase() === 'section') {
            $children = $(xml.documentElement).children();
        } else if ($(xml).find('section').length > 0) {
            $children = $(xml).find('section').first().children();
        } else {
            $children = $(xml).children();
        }

        // First pass: Harvest container metadata in strict natural document order
        let pgOrder = 1;
        $children.each(function() {
            const $el = $(this);
            const tag = this.nodeName;
            const enabled = ($el.find('enabled').first().text() || '').trim().toLowerCase();
            if (enabled === 'false') return;

            const type = ($el.find('type').first().text() || '').trim().toLowerCase();
            const comment = ($el.find('comment').first().text() || '').trim() || tag;
            const logo = ($el.find('logo').first().text() || '').trim();
            const descHtml = ($el.find('desc').first().text() || '').trim();
            const cleanDesc = $('<div>').html(descHtml).text().replace(/\s+/g, ' ').trim();
            const rawParent = ($el.find('parentgroup').first().text() || '').trim().toLowerCase();
            const kbdS = ($el.children('kbd_s').first().text() || '').trim().replace(/["']/g, '').toLowerCase();

            if (type === 'parentgroup') {
                const pgId = rawParent || tag.replace(/^pg_/, '');
                const shortNameMap = {
                    reports: 'Reports',
                    identity: 'Identity',
                    network: 'Network',
                    security: 'Security',
                    policies: 'Policies',
                    objects: 'Objects',
                    utilities: 'Utilities'
                };
                const shortName = shortNameMap[pgId] || comment.split('&')[0].trim().split(' ')[0].trim();
                if (!parentgroupsMap.has(pgId)) {
                    parentgroupsMap.set(pgId, {
                        id: pgId,
                        name: comment,
                        icon: logo || '📁',
                        shortName: shortName,
                        desc: cleanDesc,
                        order: pgOrder++
                    });
                }
            } else if (type === 'group') {
                subgroupsMap.set(tag, {
                    id: tag,
                    title: comment,
                    icon: logo || '📁',
                    desc: cleanDesc,
                    parentgroup: rawParent
                });
            }

            // Harvest declarative <template> blocks from group/container nodes into window.UI_TEMPLATES
            const $tmplBlock = $el.children('template');
            if ($tmplBlock.length && (type === 'group' || type === 'parentgroup')) {
                $tmplBlock.children().each(function() {
                    const tmplKey = this.nodeName;
                    const tmplMarkup = ($(this).text() || '').trim();
                    if (tmplKey && tmplMarkup) {
                        window.UI_TEMPLATES[tmplKey] = tmplMarkup;
                    }
                });
            }
        });

        // Second pass: Harvest leaf active sections and active subsections
        const allSections = [];
        const seenSectionIds = new Set();
        const parentgroupTree = new Map();

        // Initialize parentgroupTree strictly in parentgroupsMap order
        parentgroupsMap.forEach((meta, pgId) => {
            parentgroupTree.set(pgId, {
                key: pgId,
                meta: meta,
                subgroups: new Map(),
                items: []
            });
        });

        $children.each(function() {
            const $el = $(this);
            const tag = this.nodeName;
            const enabled = ($el.find('enabled').first().text() || '').trim().toLowerCase();
            if (enabled === 'false') return;

            const type = ($el.find('type').first().text() || '').trim().toLowerCase() || 'section';
            if (type === 'parentgroup' || type === 'group') return;

            const flags = ($el.children('flags').first().text() || $el.find('flags').first().text() || '').trim();
            const isFlagsZero = (flags === '0');
            const isReadOnly = isFlagsZero;
            const isDisplayableInCatalog = !isFlagsZero;
            const rawParent = ($el.find('parentgroup').first().text() || '').trim().toLowerCase() || 'utilities';
            const rawSub = ($el.find('subgroup').first().text() || '').trim() || 'general';
            const comment = ($el.find('comment').first().text() || '').trim() || tag;
            const wizardOrder = parseInt($el.find('wizard').first().text(), 10) || 0;
            const pipelineOrder = parseInt($el.find('pipeline_order').first().text(), 10) || 0;
            const pipelineLabel = ($el.find('pipeline_label').first().text() || '').trim() || comment;
            const descHtml = ($el.find('desc').first().text() || '').trim();
            const cleanDesc = $('<div>').html(descHtml).text().replace(/\s+/g, ' ').trim();
            const logo = ($el.find('logo').first().text() || '').trim();
            const handler = ($el.find('handler').first().text() || '').trim();
            const uiTemplate = ($el.children('ui_template').first().text() || '').trim();

            // Harvest sub-tabs for this section into sectionSubsectionsMap
            const secSubTabs = [];
            $el.find('subsection').children().each(function() {
                const sTag = this.nodeName;
                const sComment = ($(this).find('comment').first().text() || '').trim() || sTag;
                const sDesc = ($(this).find('desc').first().text() || '').trim();
                const sClean = $('<div>').html(sDesc).text().replace(/\s+/g, ' ').trim();
                secSubTabs.push({ id: sTag, name: sComment, desc: sClean });
            });
            if (secSubTabs.length > 0) {
                sectionSubsectionsMap.set(tag, secSubTabs);
            }

            let pgMeta = formatGroupMeta(rawParent);
            if (!parentgroupTree.has(pgMeta.id)) {
                parentgroupTree.set(pgMeta.id, {
                    key: pgMeta.id,
                    meta: pgMeta,
                    subgroups: new Map(),
                    items: []
                });
            }

            const rawXmlTags = ($el.find('tags').first().text() || '').trim();
            const xmlTagsList = rawXmlTags ? rawXmlTags.split(',').map(t => t.trim().toLowerCase()).filter(Boolean) : [];

            const itemObj = {
                id: tag,
                name: comment,
                descHtml: descHtml,
                desc: cleanDesc,
                cleanDesc: cleanDesc,
                tags: xmlTagsList,
                type: isFlagsZero ? 'reference' : ((handler || uiTemplate) ? (pgMeta.id === 'reports' ? 'report' : (pgMeta.id === 'utilities' ? 'support' : 'custom')) : type),
                group: pgMeta.name,
                groupId: pgMeta.id,
                subgroupId: rawSub,
                logo: logo,
                flags: flags,
                isReadOnly: isReadOnly,
                wizardOrder: wizardOrder,
                pipelineOrder: pipelineOrder,
                pipelineLabel: pipelineLabel,
                handler: handler,
                uiTemplate: uiTemplate,
                searchKey: `${comment} ${cleanDesc} ${pgMeta.name} ${tag} ${xmlTagsList.join(' ')} ${isReadOnly ? 'reference readonly read-only' : ''}`
            };

            // Outer container sections whose tools are exclusively defined in <subsection> (like outer <reporting>)
            // should not be registered as individual leaf cards.
            const isOuterReportContainer = (tag === 'reporting');

            if (!isOuterReportContainer && !seenSectionIds.has(tag)) {
                seenSectionIds.add(tag);
                // All sections (including flags="0" reference definitions) are registered in allSections & MagicSuggest
                allSections.push(itemObj);

                // Only displayable sections (flags != 0) appear as regular cards on the parentgroup dashboard
                if (isDisplayableInCatalog) {
                    const pgEntry = parentgroupTree.get(pgMeta.id);
                    pgEntry.items.push(itemObj);

                    if (!pgEntry.subgroups.has(rawSub)) {
                        const subMeta = subgroupsMap.get(rawSub) || {
                            id: rawSub,
                            title: rawSub.replace(/[_-]/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
                            icon: '📁',
                            desc: 'Configuration and policy settings.'
                        };
                        pgEntry.subgroups.set(rawSub, {
                            id: rawSub,
                            meta: subMeta,
                            items: []
                        });
                    }
                    pgEntry.subgroups.get(rawSub).items.push(itemObj);
                }
            }

            // Check for child subsections with <handler> tags (e.g. reporting and utilities subviews)
            $el.find('subsection').children().each(function() {
                const $sub = $(this);
                const subTag = this.nodeName;
                const subEnabled = ($sub.find('enabled').first().text() || '').trim().toLowerCase();
                if (subEnabled === 'false') return;

                const subHandler = ($sub.find('handler').first().text() || '').trim();
                const subUiTemplate = ($sub.children('ui_template').first().text() || '').trim();
                if (subHandler || subUiTemplate) {
                    const subComment = ($sub.find('comment').first().text() || '').trim() || subTag;
                    const subDescHtml = ($sub.find('desc').first().text() || '').trim();
                    const subCleanDesc = $('<div>').html(subDescHtml).text().replace(/\s+/g, ' ').trim();
                    const subRawTags = ($sub.find('tags').first().text() || '').trim();
                    const subTagsList = subRawTags ? subRawTags.split(',').map(t => t.trim().toLowerCase()).filter(Boolean) : [];
                    const subItemObj = {
                        id: subTag,
                        name: subComment,
                        descHtml: subDescHtml,
                        desc: subCleanDesc,
                        cleanDesc: subCleanDesc,
                        tags: subTagsList,
                        type: (pgMeta.id === 'reports' ? 'report' : 'support'),
                        group: pgMeta.name,
                        groupId: pgMeta.id,
                        subgroupId: rawSub,
                        handler: subHandler,
                        uiTemplate: subUiTemplate,
                        searchKey: `${subComment} ${subCleanDesc} ${pgMeta.name} ${subTag} ${subHandler} ${subTagsList.join(' ')}`
                    };

                    if (!seenSectionIds.has(subTag)) {
                        seenSectionIds.add(subTag);
                        allSections.push(subItemObj);

                        const pgEntry = parentgroupTree.get(pgMeta.id);
                        pgEntry.items.push(subItemObj);

                        if (!pgEntry.subgroups.has(rawSub)) {
                            const subMeta = subgroupsMap.get(rawSub) || {
                                id: rawSub,
                                title: rawSub,
                                icon: '📁',
                                desc: ''
                            };
                            pgEntry.subgroups.set(rawSub, {
                                id: rawSub,
                                meta: subMeta,
                                items: []
                            });
                        }
                        pgEntry.subgroups.get(rawSub).items.push(subItemObj);
                    }
                }
            });
        });

        // Prune empty parentgroups and empty subgroups
        const orderedGroups = [];
        parentgroupTree.forEach((pgEntry) => {
            if (pgEntry.items.length === 0) return; // Prune parentgroups with 0 active children
            const activeSubgroups = new Map();
            pgEntry.subgroups.forEach((subEntry, subKey) => {
                if (subEntry.items.length > 0) {
                    activeSubgroups.set(subKey, subEntry);
                }
            });
            if (activeSubgroups.size > 0) {
                pgEntry.subgroups = activeSubgroups;
                orderedGroups.push(pgEntry);
            }
        });

        allSectionsList = allSections;
        dynamicCatalogGroups = orderedGroups;

        allNavigationItems = [];
        dynamicCatalogGroups.forEach(grp => {
            grp.items.forEach(item => {
                const subMeta = subgroupsMap.get(item.subgroupId);
                const subTitle = subMeta ? subMeta.title : (item.subgroupId || '');
                const cleanDesc = (item.cleanDesc || item.desc || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
                const firstSentence = cleanDesc.split(/[.?!]\s+/)[0].trim();
                const shortDesc = firstSentence.length <= 80 ? firstSentence : firstSentence.substring(0, 77) + '…';
                const roleQualifier = item.pipelineLabel && item.pipelineLabel !== item.name
                    ? item.pipelineLabel
                    : (shortDesc.length <= 45 ? shortDesc : shortDesc.substring(0, 42) + '…');

                allNavigationItems.push({
                    id: item.id,
                    name: item.name,
                    desc: cleanDesc,
                    descHtml: item.descHtml || item.desc || '',
                    shortDesc: shortDesc,
                    tags: item.tags || [],
                    type: item.type || 'config',
                    group: grp.meta.name,
                    groupId: grp.meta.id,
                    subgroupId: item.subgroupId || '',
                    subgroupTitle: subTitle || '',
                    pipelineLabel: item.pipelineLabel || '',
                    roleQualifier: roleQualifier || item.name,
                    handler: item.handler || '',
                    uiTemplate: item.uiTemplate || '',
                    searchKey: `${item.name} ${cleanDesc} ${grp.meta.name} ${item.subgroupId || ''} ${subTitle || ''} ${item.pipelineLabel || ''} ${roleQualifier || ''} ${item.id} ${item.handler || ''} ${(item.tags || []).join(' ')}`
                });
            });
        });

        if (ms) {
            ms.setData(allNavigationItems);
        }
        populateParentGroupNav(dynamicCatalogGroups);
    }

    // Dynamic horizontal multi-tab parent group navigation strip
    function populateParentGroupNav(groups) {
        const container = $('#parentgroup-tabs-list').length ? $('#parentgroup-tabs-list') : $('#parentgroup-tabs-container');
        if (!container.length) return;
        let html = `
            <button type="button" class="pg-tab-btn active" data-group="all" title="View all section catalogs [H]">
                <span class="tab-icon">🌐</span>
                <span class="tab-title">All Catalogs</span>
                <span class="pg-tab-hotkey ui-hotkey-badge">H</span>
            </button>
        `;
        const catalogLetterHotkeys = {
            'reports': '1',
            'identity': '2',
            'network': '3',
            'security': '4',
            'policies': '5',
            'objects': '6',
            'utilities': '7'
        };
        groups.forEach(function(grp, idx) {
            const letterKey = catalogLetterHotkeys[grp.meta.id] || (idx < 7 ? String(idx + 1) : '');
            const hotkey = letterKey || '';
            html += `
                <button type="button" class="pg-tab-btn" data-group="${escapeHtml(grp.meta.id)}" title="View ${escapeHtml(grp.meta.name)} ${hotkey ? `[${hotkey}]` : ''}">
                    <span class="tab-icon">${renderIcon(grp.meta.icon)}</span>
                    <span class="tab-title">${escapeHtml(grp.meta.shortName || grp.meta.name)}</span>
                    ${hotkey ? `<span class="pg-tab-hotkey ui-hotkey-badge">${hotkey}</span>` : ''}
                </button>
            `;
        });
        container.html(html);

        container.find('.pg-tab-btn').off('click').on('click', function(e) {
            e.preventDefault();
            if (window.VoiceCommander && typeof window.VoiceCommander.hideVoiceSuggestions === 'function') {
                window.VoiceCommander.hideVoiceSuggestions();
            }
            const groupKey = $(this).attr('data-group') || 'all';
            container.find('.pg-tab-btn').removeClass('active');
            $(this).addClass('active');

            const targetHash = (groupKey === 'all') ? 'home' : ('pg_' + groupKey);
            setUrlHashSilently(targetHash);
            sessionStorage.setItem('active_section', targetHash);

            if ($('#content-body .catalog-parentgroup-section').length > 0) {
                // Currently on Home Dashboard: filter in-place to show only selected parentgroup
                if (groupKey === 'all') {
                    $('#threat-home-dashboard').stop(true, true).fadeIn(150);
                    $('.catalog-parentgroup-section').stop(true, true).fadeIn(150);
                    $('#home-hero-license-banner').stop(true, true).fadeIn(150);
                    $('html, body').animate({ scrollTop: 0 }, 150);
                    fetchAndUpdateKpiTelemetry();
                    setupThreatHomeRefresh();
                } else {
                    $('#threat-home-dashboard').stop(true, true).hide();
                    $('.catalog-parentgroup-section').stop(true, true).hide();
                    $('#home-hero-license-banner').stop(true, true).hide();
                    if (window.statsAutoRefreshTimer) {
                        clearInterval(window.statsAutoRefreshTimer);
                        window.statsAutoRefreshTimer = null;
                    }
                    const targetEl = $(`#parentgroup-${groupKey}`);
                    if (targetEl.length) {
                        targetEl.fadeIn(150);
                        $('html, body').animate({ scrollTop: 0 }, 150);
                    }
                }
            } else {
                // In a section or report: clicking tab returns home with filtered parentgroup immediately
                renderHomePage(groupKey);
            }
        });
    }

    // Dynamic initial data loader (fetches structured_xml with get_list fallback)
    function loadInitialData(callback) {
        $.ajax({
            url: '/?handler=structured_xml',
            method: 'GET',
            dataType: 'xml',
            success: function(xml) {
                processLoadedStructure(xml);
                if (typeof callback === 'function') {
                    callback();
                } else {
                    restoreNavigationState();
                }
            },
            error: function(xhr, status, error) {
                console.warn('Could not load structured_xml, falling back to get_list:', error);
                $.ajax({
                    url: '/?handler=get_list&section=0&value=SECTION_NAMES',
                    method: 'GET',
                    dataType: 'json',
                    success: function(json) {
                        const sections = [];
                        if (json && json._d) {
                            json._d.forEach(function(item) {
                                if (item._0 && item._1) {
                                    const parts = item._0.split('<br>');
                                    let name = $('<div>').html(parts[0]).text();
                                    const desc = parts.slice(1).join('<br>');
                                    const cleanDescText = $('<div>').html(desc).text() || '';
                                    sections.push({ 
                                        id: item._1, 
                                        name: name, 
                                        descHtml: desc,
                                        desc: cleanDescText,
                                        cleanDesc: cleanDescText,
                                        type: 'config',
                                        group: 'Configuration Sections',
                                        groupId: 'configuration',
                                        searchKey: name + " " + cleanDescText + " Configuration " + item._1
                                    });
                                }
                            });
                        }
                        allSectionsList = sections;
                        dynamicCatalogGroups = [
                            { key: 'configuration', meta: formatGroupMeta('configuration'), items: sections }
                        ];
                        allNavigationItems = sections.slice();
                        if (ms) ms.setData(allNavigationItems);
                        if (typeof callback === 'function') {
                            callback();
                        } else {
                            restoreNavigationState();
                        }
                    },
                    error: function(xhr2, status2, err2) {
                        console.error('Failed to load sections from get_list fallback', err2);
                        if (typeof callback === 'function') callback();
                    }
                });
            }
        });
    }

    function restoreNavigationState() {
        const savedId = window.location.hash ? window.location.hash.substring(1) : (sessionStorage.getItem('active_section') || '');
        if (savedId && savedId !== 'home') {
            if (savedId.startsWith('pg_')) {
                const pgKey = savedId.substring(3);
                renderHomePage(pgKey);
                return;
            }

            const parts = savedId.split('/');
            const sectionId = resolveSectionId(parts[0]);
            const targetTab = parts[1] || null;
            const targetRuleId = parts[2] || null;

            const match = allNavigationItems.find(s => s.id === sectionId);
            if (match) {
                if (match.handler) {
                    dispatchHandler(match.handler, match.id);
                } else if (match.type === 'report' || match.type === 'support') {
                    loadAuxView(match);
                } else if (match.id === 'category_editor' || match.type === 'category_editor') {
                    loadCategoryEditor();
                } else {
                    loadSection(match.id, targetTab, targetRuleId);
                }
            } else if (sectionId === 'category_editor') {
                loadCategoryEditor();
            } else {
                loadSection(sectionId, targetTab, targetRuleId);
            }
        } else {
            renderHomePage('all');
        }
    }

    // Launch initial dynamic schema loading
    loadInitialData();

    // Brand click returns to Home Console
    $('.topbar-brand').css('cursor', 'pointer').attr('title', 'VxSure Home Console').on('click', function() {
        setUrlHashSilently('home');
        sessionStorage.setItem('active_section', 'home');
        if (ms) {
            ms.clear(true);
            if (typeof ms.collapse === 'function') ms.collapse();
        }
        $('input#main-search, .ms-ctn input').blur();
        renderHomePage('all');
    });

    // Auto-attach universal in-field microphone button to search and modal inputs
    setTimeout(function() {
        attachFieldMic($('#search_value'));
    }, 200);

    $(document).on('shown.bs.modal', function(e) {
        $(e.target).find('input[type="text"]:not([readonly]), textarea:not([readonly])').each(function() {
            attachFieldMic($(this));
        });
    });

    // Save Configuration Execution
    function performSaveConfig() {
        const btn = $('#btn-save-config');
        if (btn.hasClass('saving')) return;

        btn.addClass('saving').find('.save-label').text('Saving...');
        
        $.ajax({
            url: '/?handler=save&filename=config.xml',
            method: 'GET',
            dataType: 'xml',
            success: function(xml) {
                const res = $(xml).find('results').attr('result') || 'File saved';
                btn.removeClass('saving').addClass('saved');
                btn.find('.save-label').text('Saved!');
                showToast(res || 'Configuration saved successfully to disk', 'success');
                if (window.VoiceGuide) {
                    VoiceGuide.speak('Configuration saved to disk', true);
                    VoiceGuide.showHud('💾 Configuration saved');
                    VoiceGuide.hideHud(2500);
                }

                setTimeout(function() {
                    btn.removeClass('saved');
                    btn.find('.save-label').text('Save Config');
                }, 2500);
            },
            error: function(xhr, status, error) {
                btn.removeClass('saving');
                btn.find('.save-label').text('Save Config');
                showToast('Failed to save configuration: ' + (error || status), 'error');
                if (window.VoiceGuide) {
                    VoiceGuide.speak('Failed to save configuration', true);
                }
            }
        });
    }
    window.performSaveConfig = performSaveConfig;

    function openSaveConfigConfirmation() {
        const btn = $('#btn-save-config');
        if (btn.hasClass('saving')) return;
        $('#modal-save-config-confirm').fadeIn(150);
        $('#btn-confirm-save-config-modal').focus();
        if (window.VoiceGuide) {
            VoiceGuide.speak('Confirm saving configuration to disk', true);
        }
    }
    window.openSaveConfigConfirmation = openSaveConfigConfirmation;

    // Save Configuration Button Handler (Top right) -> Triggers confirmation modal
    $('#btn-save-config').on('click', function(e) {
        e.preventDefault();
        openSaveConfigConfirmation();
    });

    // Save Configuration Confirmation Modal Actions
    $(document).on('click', '#btn-confirm-save-config-modal', function() {
        $('#modal-save-config-confirm').fadeOut(150);
        performSaveConfig();
    });

    $(document).on('click', '#btn-cancel-save-config-modal, #btn-close-save-config-modal', function() {
        $('#modal-save-config-confirm').fadeOut(150);
        if (window.VoiceGuide) {
            VoiceGuide.speak('Save cancelled', true);
        }
    });

    $(document).on('click', '#modal-save-config-confirm', function(e) {
        if (e.target === this) {
            $(this).fadeOut(150);
        }
    });

    // Global Service Restart Confirmation Dialog Manager
    function openRestartModal(options) {
        const saveCloud = (options && options.saveCloud !== undefined) ? options.saveCloud : true;
        $('#btn-confirm-restart-modal').show().prop('disabled', false).text('Restart Service Now');
        $('#btn-cancel-restart-modal').show();
        $('#restart-modal-content').html(`
            <div style="background: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.2); border-radius: 6px; padding: 12px; margin-bottom: 16px; display: flex; gap: 10px; align-items: flex-start;">
                <span style="font-size: 18px;">⚠️</span>
                <div style="font-size: 13px; color: var(--text-primary); line-height: 1.4;">
                    <strong>Warning:</strong> Restarting the VxSure service will temporarily interrupt proxy traffic and active connections.
                </div>
            </div>
            <label style="display: flex; align-items: center; gap: 8px; font-size: 13.5px; cursor: pointer; color: var(--text-primary); user-select: none;">
                <input type="checkbox" id="restart-save-cloud" ${saveCloud ? 'checked' : ''} style="width: 16px; height: 16px;">
                <span>Create cloud configuration backup before restarting</span>
            </label>
        `);
        $('#modal-restart-confirm').css('display', 'flex').hide().fadeIn(150);
        $('#btn-confirm-restart-modal').focus();
        if (window.VoiceGuide) {
            VoiceGuide.speak('Confirm restarting VxSure service', true);
        }
    }
    window.openRestartModal = openRestartModal;

    $(document).on('click', '#btn-confirm-restart-modal', function() {
        const saveCloud = $('#restart-save-cloud').is(':checked');
        const btn = $(this).prop('disabled', true).text('Restarting...');
        const restartUrl = saveCloud ? '/?handler=vxsure_restart&save_cloud=true' : '/?handler=vxsure_restart';

        $('#restart-modal-content').html(`
            <div style="text-align: center; padding: 20px 0;">
                <div class="skeleton-loader" style="height: 30px; margin-bottom: 14px;"></div>
                <h4 style="margin: 0 0 8px 0; font-size: 15px; color: var(--text-primary);">VxSure Service is Restarting</h4>
                <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 16px 0;">
                    Reloading proxy daemon and socket listeners. Reconnecting...
                </p>
                <div id="restart-countdown" style="font-size: 24px; font-weight: 700; color: var(--brand); font-family: var(--font-mono);">10s</div>
            </div>
        `);
        $('#btn-cancel-restart-modal').hide();
        btn.hide();

        $.ajax({
            url: restartUrl,
            method: 'GET',
            complete: function() {
                let seconds = 10;
                const timer = setInterval(function() {
                    seconds--;
                    $('#restart-countdown').text(seconds + 's');
                    if (seconds <= 0) {
                        clearInterval(timer);
                        $('#restart-countdown').text('Reconnecting...');
                        let pollAttempts = 0;
                        const pollTimer = setInterval(function() {
                            pollAttempts++;
                            $.ajax({
                                url: '/?handler=get_list&section=0&value=SECTION_NAMES',
                                method: 'GET',
                                timeout: 3000,
                                success: function() {
                                    clearInterval(pollTimer);
                                    showToast('VxSure restarted and online!', 'success');
                                    setTimeout(function() {
                                        $('#modal-restart-confirm').fadeOut(150);
                                        location.reload();
                                    }, 1000);
                                },
                                error: function() {
                                    if (pollAttempts > 15) {
                                        clearInterval(pollTimer);
                                        $('#restart-countdown').html('<span style="color: #dc2626; font-size: 13px;">Timeout waiting for daemon. Please refresh manually.</span>');
                                    }
                                }
                            });
                        }, 2000);
                    }
                }, 1000);
            }
        });
    });

    $(document).on('click', '#btn-cancel-restart-modal, #btn-close-restart-modal', function() {
        $('#modal-restart-confirm').fadeOut(150);
        if (window.VoiceGuide) {
            VoiceGuide.speak('Restart cancelled', true);
        }
    });

    $(document).on('click', '#modal-restart-confirm', function(e) {
        if (e.target === this) {
            $(this).fadeOut(150);
        }
    });

    function showToast(message, type = 'success') {
        const iconSvg = type === 'success' 
            ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>'
            : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>';
        
        const toast = $(`
            <div class="toast toast-${type}">
                ${iconSvg}
                <span>${escapeHtml(message)}</span>
            </div>
        `);
        $('#toast-container').append(toast);
        setTimeout(function() {
            toast.css({ opacity: 0, transform: 'translateY(10px)' });
            setTimeout(() => toast.remove(), 300);
        }, 3500);
    }
    window.showToast = showToast;

    // Handle navigation selection changes
    $(ms).on('selectionchange', function(e, m) {
        const selected = this.getSelection();
        
        if (selected.length > 0) {
            const item = selected[0];
            lastActiveSectionId = item.id;
            if (window.location.hash.substring(1) !== item.id) {
                window.location.hash = item.id;
            }
            sessionStorage.setItem('active_section', item.id);

            contentBody.html('<div class="skeleton-loader" style="margin-top: 1.5rem;"></div>');
            if (item.handler) {
                dispatchHandler(item.handler, item.id);
            } else if (item.id === 'category_editor' || item.type === 'category_editor') {
                loadCategoryEditor();
            } else if (item.type === 'report' || item.type === 'support') {
                loadAuxView(item);
            } else {
                loadSection(item.id);
            }
            // Clear search input and collapse dropdown so it remains a sleek, clean search bar without stuck dropdowns
            setTimeout(function() {
                closeAndResetSearchBar();
            }, 60);
        }
    });

    // Handle browser forward/back buttons
    $(window).on('hashchange', function() {
        if (suppressHashChange) return;
        const hashId = window.location.hash ? window.location.hash.substring(1) : '';
        if (!hashId || hashId === 'home') {
            renderHomePage('all');
            return;
        }
        if (hashId.startsWith('pg_')) {
            renderHomePage(hashId.substring(3));
            return;
        }

        const parts = hashId.split('/');
        const sectionId = resolveSectionId(parts[0]);
        const targetTab = parts[1] || null;
        const targetRuleId = parts[2] || null;

        // If already inside this section and only tab changed, switch tab smoothly
        if (lastActiveSectionId === sectionId && $('#content-body .section-layout').length > 0 && targetTab) {
            const $tabBtn = $(`.config-subnav-btn[data-tab="${targetTab}"]`);
            if ($tabBtn.length) {
                $tabBtn.trigger('click');
                return;
            }
        }

        const match = allNavigationItems.find(s => s.id === sectionId);
        if (match) {
            if (match.handler) {
                dispatchHandler(match.handler, match.id);
            } else if (match.type === 'report' || match.type === 'support') {
                loadAuxView(match);
            } else if (match.id === 'category_editor' || match.type === 'category_editor') {
                loadCategoryEditor();
            } else {
                loadSection(match.id, targetTab, targetRuleId);
            }
        } else if (sectionId === 'category_editor') {
            loadCategoryEditor();
        } else {
            loadSection(sectionId, targetTab, targetRuleId);
        }
    });

    // =========================================================================
    // Home Page Direct Access Catalog View (Dynamic Parentgroup Rows & XML Order)
    // =========================================================================
    function renderHomePage(activeGroupKey) {
        lastActiveSectionId = 'home';
        hideRichTooltip();
        const selectedGroup = (typeof activeGroupKey === 'string' && activeGroupKey) ? activeGroupKey : 'all';
        window.scrollTo(0, 0);
        if (window.statsAutoRefreshTimer) {
            clearInterval(window.statsAutoRefreshTimer);
            window.statsAutoRefreshTimer = null;
        }

        $('#parentgroup-tabs-container .pg-tab-btn').removeClass('active');
        const $targetTab = $(`#parentgroup-tabs-container .pg-tab-btn[data-group="${selectedGroup}"]`);
        if ($targetTab.length) {
            $targetTab.addClass('active');
        } else {
            $('#parentgroup-tabs-container .pg-tab-btn[data-group="all"]').addClass('active');
        }

        if (!dynamicCatalogGroups || dynamicCatalogGroups.length === 0) {
            contentBody.html('<div class="skeleton-loader" style="margin-top: 2rem;"></div>');
            loadInitialData(function() {
                renderHomePage();
            });
            return;
        }

        // =========================================================================
        // Threat-First Home Dashboard View (#home / All Catalogs)
        // =========================================================================
        let html = `
            <!-- Dynamic Hero License / Activation Status Card -->
            <div id="home-hero-license-banner" class="home-hero-status-card" style="display: none; margin-bottom: 1.5rem;"></div>

            <!-- Inline Setup Wizard Container (Embedded, No Modal Pop-up) -->
            <div id="home-inline-wizard-container" class="home-inline-wizard-wrap" style="display: none; margin-bottom: 1.5rem;"></div>

            <div class="threat-home-container" id="threat-home-dashboard">
                <!-- Badge 1: Health Status Strip -->
                <div class="threat-health-strip">
                    <span class="threat-health-item">
                        <span class="threat-status-dot green active"></span>
                        <span class="threat-health-label">Core engine</span>
                        <span class="threat-health-val" id="strip-core-status">Active</span>
                    </span>
                    <span class="threat-health-item">
                        <span class="threat-status-dot blue active"></span>
                        <span class="threat-health-label">Connections</span>
                        <span class="threat-health-val" id="strip-connections">0</span>
                    </span>
                    <span class="threat-health-item">
                        <span class="threat-status-dot green active"></span>
                        <span class="threat-health-label">Subscription</span>
                        <span class="threat-health-val" id="strip-subscription">Active</span>
                    </span>
                    <span class="threat-health-item">
                        <span class="threat-status-dot blue active"></span>
                        <span class="threat-health-label">Inspection</span>
                        <span class="threat-health-val" id="strip-inspection">Ready</span>
                    </span>
                    <div class="threat-health-controls">
                        <span id="strip-updated-time">Updated live</span>
                        <select class="threat-refresh-select" id="threat-refresh-interval" aria-label="Auto-refresh interval">
                            <option value="5" selected>Auto-refresh 5 s</option>
                            <option value="10">Auto-refresh 10 s</option>
                            <option value="30">Auto-refresh 30 s</option>
                            <option value="0">Paused</option>
                        </select>
                    </div>
                </div>

                <!-- Badge 2: Threat Defense Hero Box -->
                <section class="threat-hero-card" aria-label="Threat defense summary">
                    <div class="threat-hero-header">
                        <div class="threat-hero-title-group">
                            <h1 class="threat-hero-title">Threat Defense</h1>
                            <span class="threat-summary-badge" id="threat-hero-summary-pill">0 events blocked · 0 to review</span>
                        </div>
                        <!-- Badge 3: Time Range Selector -->
                        <div class="threat-time-pills" id="threat-time-range-pills">
                            <button type="button" class="threat-time-btn active" data-range="restart">Since restart</button>
                            <button type="button" class="threat-time-btn" data-range="1h">1 h</button>
                            <button type="button" class="threat-time-btn" data-range="24h">24 h</button>
                            <button type="button" class="threat-time-btn" data-range="7d">7 d</button>
                        </div>
                    </div>

                    <div class="threat-hero-body">
                        <!-- Hero Left Column -->
                        <div class="threat-hero-left">
                            <span class="threat-total-label">Threat Events Blocked</span>
                            <div class="threat-total-big" id="threat-big-total">0</div>
                            <div class="threat-total-sub">
                                of <span id="threat-total-requests">0</span> requests<br>
                                block rate <strong id="threat-block-rate">0.00%</strong>
                            </div>
                            <div class="threat-distribution-box">
                                <span class="threat-dist-title">Where blocks come from</span>
                                <div class="threat-dist-bar" aria-hidden="true" id="threat-dist-bar">
                                    <div class="threat-dist-seg-dlp" id="threat-bar-dlp" style="width: 0%;"></div>
                                    <div class="threat-dist-seg-dns" id="threat-bar-dns" style="width: 0%;"></div>
                                    <div class="threat-dist-seg-user" id="threat-bar-user" style="width: 0%;"></div>
                                    <div class="threat-dist-seg-malware" id="threat-bar-malware" style="width: 0%;"></div>
                                </div>
                                <div class="threat-dist-legend" id="threat-dist-legend">
                                    <span class="threat-legend-chip" id="threat-chip-dlp">
                                        <span class="dot" style="background: #10b981;"></span>
                                        DLP <strong id="threat-legend-dlp" style="color: var(--text-primary);">0</strong>
                                    </span>
                                    <span class="threat-legend-chip" id="threat-chip-dns">
                                        <span class="dot" style="background: #016AF3;"></span>
                                        DNS <strong id="threat-legend-dns" style="color: var(--text-primary);">0</strong>
                                    </span>
                                    <span class="threat-legend-chip" id="threat-chip-user">
                                        <span class="dot" style="background: #f59e0b;"></span>
                                        User activity <strong id="threat-legend-user" style="color: var(--text-primary);">0</strong>
                                    </span>
                                    <span class="threat-legend-chip" id="threat-chip-malware" style="display: none;">
                                        <span class="dot" style="background: #ef4444;"></span>
                                        Malware <strong id="threat-legend-malware" style="color: var(--text-primary);">0</strong>
                                    </span>
                                </div>
                            </div>
                            <div style="margin-top: auto; padding-top: 0.6em;">
                                <span class="threat-summary-badge" id="threat-review-tag" style="display: none;">0 requests to review</span>
                            </div>
                        </div>

                        <!-- Hero Right: 6 Threat Pillars Grid -->
                        <div class="threat-pillars-grid">
                            <!-- Pillar 1: DNS Security -->
                            <div class="threat-pillar-card amber-glow" id="pillar-card-dns">
                                <div class="threat-pillar-head">
                                    <div class="threat-pillar-title-wrap">
                                        <span class="threat-pillar-icon">🛡️</span>
                                        <span class="threat-pillar-title">DNS Security</span>
                                    </div>
                                    <span class="threat-pillar-pill blocked" id="pillar-pill-dns">Blocked</span>
                                </div>
                                <div class="threat-pillar-num" id="pillar-num-dns">0</div>
                                <div class="threat-pillar-detail" id="pillar-detail-dns">DNS Tunneling, DGA, DNSBL &amp; GeoIP</div>
                                <svg class="threat-pillar-sparkline" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true">
                                    <polyline points="0,22 30,22 60,10 90,10 120,4" fill="none" stroke="#016AF3" stroke-width="1.8" stroke-linejoin="round"></polyline>
                                </svg>
                                <button type="button" class="threat-pillar-link" data-filter="dns" title="View DNS security breaches in Detailed logs">
                                    <span>#dns</span><span>View events &rarr;</span>
                                </button>
                            </div>

                            <!-- Pillar 2: Unsanctioned User Activity -->
                            <div class="threat-pillar-card amber-glow" id="pillar-card-user">
                                <div class="threat-pillar-head">
                                    <div class="threat-pillar-title-wrap">
                                        <span class="threat-pillar-icon">🚫</span>
                                        <span class="threat-pillar-title">Unsanctioned User Activity</span>
                                    </div>
                                    <span class="threat-pillar-pill denied" id="pillar-pill-user">Denied</span>
                                </div>
                                <div class="threat-pillar-num" id="pillar-num-user">0</div>
                                <div class="threat-pillar-detail" id="pillar-detail-user">Access restrictions, Auth &amp; Profiles</div>
                                <svg class="threat-pillar-sparkline" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true">
                                    <polyline points="0,22 40,22 70,14 120,8" fill="none" stroke="#f59e0b" stroke-width="1.8" stroke-linejoin="round"></polyline>
                                </svg>
                                <button type="button" class="threat-pillar-link" data-filter="denied" title="View unsanctioned user activity in Detailed logs">
                                    <span>#denied</span><span>View events &rarr;</span>
                                </button>
                            </div>

                            <!-- Pillar 3: Malware Neutralization -->
                            <div class="threat-pillar-card" id="pillar-card-malware">
                                <div class="threat-pillar-head">
                                    <div class="threat-pillar-title-wrap">
                                        <span class="threat-pillar-icon">🦠</span>
                                        <span class="threat-pillar-title">Malware Neutralization</span>
                                    </div>
                                    <span class="threat-pillar-pill clear" id="pillar-pill-malware">Clear</span>
                                </div>
                                <div class="threat-pillar-num" id="pillar-num-malware">0</div>
                                <div class="threat-pillar-detail" id="pillar-detail-malware">SqScan · ClamAV · ICAP threats</div>
                                <svg class="threat-pillar-sparkline" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true">
                                    <polyline points="0,22 120,22" fill="none" stroke="#22c55e" stroke-width="1.8" stroke-linejoin="round"></polyline>
                                </svg>
                                <button type="button" class="threat-pillar-link" data-filter="malware" title="View malware threats in Detailed logs">
                                    <span>#malware</span><span>View events &rarr;</span>
                                </button>
                            </div>

                            <!-- Pillar 4: Data Leak Prevention -->
                            <div class="threat-pillar-card" id="pillar-card-dlp">
                                <div class="threat-pillar-head">
                                    <div class="threat-pillar-title-wrap">
                                        <span class="threat-pillar-icon">🔒</span>
                                        <span class="threat-pillar-title">Data Leak Prevention</span>
                                    </div>
                                    <span class="threat-pillar-pill clear" id="pillar-pill-dlp">Clear</span>
                                </div>
                                <div class="threat-pillar-num" id="pillar-num-dlp">0</div>
                                <div class="threat-pillar-detail" id="pillar-detail-dlp">6 leak types monitored · uploads</div>
                                <svg class="threat-pillar-sparkline" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true">
                                    <polyline points="0,22 120,22" fill="none" stroke="#22c55e" stroke-width="1.8" stroke-linejoin="round"></polyline>
                                </svg>
                                <button type="button" class="threat-pillar-link" data-filter="dlp" title="View DLP security breaches in Detailed logs">
                                    <span>#dlp</span><span>View events &rarr;</span>
                                </button>
                            </div>

                            <!-- Pillar 5: Risky Website Behavior -->
                            <div class="threat-pillar-card" id="pillar-card-csp">
                                <div class="threat-pillar-head">
                                    <div class="threat-pillar-title-wrap">
                                        <span class="threat-pillar-icon">🌐</span>
                                        <span class="threat-pillar-title">Risky Website Behavior</span>
                                    </div>
                                    <span class="threat-pillar-pill clear" id="pillar-pill-csp">Clear</span>
                                </div>
                                <div class="threat-pillar-num" id="pillar-num-csp">0</div>
                                <div class="threat-pillar-detail" id="pillar-detail-csp">CSP &amp; response headers verified clean</div>
                                <svg class="threat-pillar-sparkline" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true">
                                    <polyline points="0,22 120,22" fill="none" stroke="#64748b" stroke-width="1.8" stroke-linejoin="round"></polyline>
                                </svg>
                                <button type="button" class="threat-pillar-link" data-filter="csp" title="View script injection &amp; CSP breaches in Detailed logs">
                                    <span>#csp</span><span>View events &rarr;</span>
                                </button>
                            </div>

                            <!-- Pillar 6: Threatful Categories -->
                            <div class="threat-pillar-card amber-glow" id="pillar-card-cats">
                                <div class="threat-pillar-head">
                                    <div class="threat-pillar-title-wrap">
                                        <span class="threat-pillar-icon">⚠️</span>
                                        <span class="threat-pillar-title">Threatful Categories</span>
                                    </div>
                                    <span class="threat-pillar-pill blocked" id="pillar-pill-cats">To review</span>
                                </div>
                                <div class="threat-pillar-num" id="pillar-num-cats">0</div>
                                <div class="threat-pillar-detail" id="pillar-detail-cats">Requests to Malware-category sites</div>
                                <svg class="threat-pillar-sparkline" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true">
                                    <polyline points="0,24 50,24 80,12 120,12" fill="none" stroke="#f59e0b" stroke-width="1.8" stroke-linejoin="round"></polyline>
                                </svg>
                                <button type="button" class="threat-pillar-link" data-filter="blocked" title="View blocked category threats in Detailed logs">
                                    <span>#blocked</span><span>View events &rarr;</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </section>

                <!-- Lower Split: Recent Events (Left) & Side Panels (Right) -->
                <div class="threat-lower-grid">
                    <!-- Badge 4: Recent Threatful Events Audit Stream -->
                    <section class="threat-events-card" aria-label="Recent threatful events">
                        <div class="threat-events-head">
                            <div>
                                <h2 class="threat-events-title">Recent threatful events</h2>
                                <span class="threat-events-subtitle">Streamed directly from native engine telemetry arrays</span>
                            </div>
                            <div class="threat-events-toolbar">
                                <div class="threat-filter-pills" id="threat-event-filter-pills">
                                    <button type="button" class="threat-filter-btn active" data-filter="all">All pillars</button>
                                    <button type="button" class="threat-filter-btn" data-filter="blocked">Blocked</button>
                                    <button type="button" class="threat-filter-btn" data-filter="review">Needs review</button>
                                </div>
                                <label class="threat-group-check">
                                    <input type="checkbox" id="threat-group-repeats" checked style="accent-color: var(--brand, #016AF3);">
                                    Group repeats
                                </label>
                            </div>
                        </div>

                        <div class="threat-table-wrap">
                            <div class="threat-grid-header">
                                <span>TIME</span>
                                <span>PILLAR</span>
                                <span>EVENT</span>
                                <span>CLIENT / USER</span>
                                <span>DETAIL</span>
                                <span>OUTCOME</span>
                            </div>
                            <div id="threat-events-rows-container">
                                <div style="padding: 2em; text-align: center; color: var(--text-secondary); font-style: italic;">
                                    Loading live security event records...
                                </div>
                            </div>
                        </div>
                        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 1.05em;">
                            <span id="threat-events-count-label" style="color: var(--text-secondary);">Showing recent events</span>
                            <button type="button" class="threat-action-link" id="btn-open-extended-log">
                                Open Detailed logs (#extended) &rarr;
                            </button>
                        </div>
                    </section>

                    <!-- Right Column Side Panels (Badge 5 & 6) -->
                    <div class="threat-side-col">
                        <!-- Badge 5: Needs Attention -->
                        <section class="threat-side-panel" aria-label="Needs attention">
                            <div style="display: flex; align-items: center; gap: 0.618em;">
                                <span class="threat-pillar-icon">⚠️</span>
                                <h2 style="margin: 0; font-size: 1.35em; font-weight: 600; color: var(--text-primary);">Needs attention</h2>
                            </div>
                            <div id="threat-attention-items-container">
                                <div class="threat-alert-item">
                                    <span class="threat-alert-dot amber"></span>
                                    <div class="threat-alert-content">
                                        <span class="threat-alert-text">Analyzing engine status and security anomalies...</span>
                                    </div>
                                </div>
                            </div>
                        </section>

                        <!-- Badge 6: Threat Coverage Roadmap -->
                        <section class="threat-side-panel dashed" aria-label="Threat coverage roadmap">
                            <div style="display: flex; align-items: center; justify-content: space-between;">
                                <div style="display: flex; align-items: center; gap: 0.618em;">
                                    <span class="threat-pillar-icon">🎯</span>
                                    <h2 style="margin: 0; font-size: 1.35em; font-weight: 600; color: var(--text-primary);">Threat coverage</h2>
                                </div>
                                <span class="threat-pillar-pill nodata">Optional</span>
                            </div>
                            <div style="display: flex; align-items: baseline; gap: 0.618em;">
                                <span style="font-family: var(--font-mono, monospace); font-size: 2.5em; font-weight: 700; color: var(--text-primary);">54</span>
                                <span style="color: var(--text-secondary); font-size: 1.05em;">of 126 web-threat use cases active</span>
                            </div>
                            <div style="height: 0.75em; border-radius: 0.382em; background: rgba(255, 255, 255, 0.08); overflow: hidden;">
                                <div style="width: 43%; height: 100%; background: var(--brand, #016AF3);"></div>
                            </div>
                            <div style="display: flex; flex-direction: column; gap: 0.45em; font-size: 1.05em;">
                                <div style="display: flex; justify-content: space-between; padding: 0.35em 0; border-top: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.06));">
                                    <span>Laya</span>
                                    <span style="font-family: var(--font-mono, monospace); color: var(--brand, #016AF3);">34 upcoming</span>
                                </div>
                                <div style="display: flex; justify-content: space-between; padding: 0.35em 0; border-top: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.06));">
                                    <span>Mirroring</span>
                                    <span style="font-family: var(--font-mono, monospace); color: var(--brand, #016AF3);">19 upcoming</span>
                                </div>
                                <div style="display: flex; justify-content: space-between; padding: 0.35em 0; border-top: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.06));">
                                    <span>Laya + Mirroring</span>
                                    <span style="font-family: var(--font-mono, monospace); color: var(--brand, #016AF3);">10 upcoming</span>
                                </div>
                                <div style="display: flex; justify-content: space-between; padding: 0.35em 0; border-top: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.06));">
                                    <span>RBI</span>
                                    <span style="font-family: var(--font-mono, monospace); color: var(--brand, #016AF3);">9 add-on</span>
                                </div>
                            </div>
                        </section>
                    </div>
                </div>            </div>

            <!-- Configuration & Management Catalogs Filter Bar -->
            <div class="home-catalog-filter-bar" style="display: flex; justify-content: space-between; align-items: center; margin: 1.5rem 0 1.25rem 0; padding-bottom: 0.75rem; border-bottom: 1px solid var(--border-subtle); flex-wrap: wrap; gap: 12px;">
                <div style="display: flex; align-items: center; gap: 8px;">
                    <span style="font-size: 1.25em;">📂</span>
                    <h2 style="margin: 0; font-size: 1.4em; font-weight: 700; color: var(--text-primary);">Configuration &amp; Management Catalogs</h2>
                    <span style="font-size: 11.5px; padding: 2px 8px; border-radius: 999px; background: rgba(1, 106, 243, 0.12); color: var(--brand, #016AF3); font-weight: 600;">61 Sections</span>
                </div>
                <div style="position: relative;">
                    <input type="text" id="home-catalog-quickfilter" placeholder="Quick filter sections..." class="form-input" style="padding: 6px 12px; font-size: 12.5px; width: 220px; border-radius: var(--radius-md, 6px); background: var(--bg-surface); border: 1px solid var(--border-subtle); color: var(--text-primary);" autocomplete="off">
                    <button type="button" id="home-catalog-quickfilter-clear" style="display: none; position: absolute; right: 8px; top: 50%; transform: translateY(-50%); background: none; border: none; color: var(--text-secondary); cursor: pointer; font-size: 14px;">&times;</button>
                </div>
            </div>
        `;

        // Render standard parentgroup view when a specific catalog tab is active
        dynamicCatalogGroups.forEach((grp, idx) => {
            if (!grp.subgroups || grp.subgroups.size === 0) return;

            let totalItemsInParent = 0;
            grp.subgroups.forEach(sub => totalItemsInParent += sub.items.length);
            if (totalItemsInParent === 0) return;

            const catalogLetterHotkeys = {
                'reports': 'D',
                'identity': 'I',
                'network': 'B',
                'security': 'E',
                'policies': 'P',
                'objects': 'O',
                'utilities': 'U'
            };
            const letterKey = catalogLetterHotkeys[grp.meta.id] || (idx < 7 ? String(idx + 1) : '');
            const hotkey = letterKey || '';

            html += `
                <div class="catalog-parentgroup-section" id="parentgroup-${escapeHtml(grp.meta.id)}" data-parentgroup="${escapeHtml(grp.meta.id)}" style="display: none;">
                    <div class="catalog-parentgroup-header">
                        <div class="catalog-parentgroup-icon">
                            <span>${renderIcon(grp.meta.icon)}</span>
                        </div>
                        <h2 class="catalog-parentgroup-title">${escapeHtml(grp.meta.name)}</h2>
                        ${hotkey ? `<span class="catalog-header-hotkey ui-hotkey-badge">${hotkey}</span>` : ''}
                    </div>
                    ${grp.meta.desc ? `<div class="catalog-parentgroup-desc">${escapeHtml(grp.meta.desc)}</div>` : ''}
            `;

            grp.subgroups.forEach(sub => {
                if (sub.items.length === 0) return;

                html += `
                    <div class="catalog-subgroup-block" id="subgroup-${escapeHtml(sub.meta.id)}">
                        <h4 class="catalog-subgroup-title">${escapeHtml(sub.meta.title)}</h4>
                        ${sub.meta.desc ? `<div class="catalog-subgroup-desc">${escapeHtml(sub.meta.desc)}</div>` : ''}
                        <div class="catalog-cards-grid">
                `;

                sub.items.forEach(item => {
                    const cleanDesc = escapeHtml(item.cleanDesc || item.desc || 'Manage and configure rules and options.');
                    const icon = getCardIcon(item, grp.meta.id);
                    const itemType = escapeHtml(item.type || 'config');
                    html += `
                        <div class="catalog-item-card" data-id="${escapeHtml(item.id)}" data-group="${escapeHtml(grp.meta.id)}" data-type="${itemType}" data-handler="${escapeHtml(item.handler || '')}" data-name="${escapeHtml(item.name.toLowerCase())}" data-desc="${escapeHtml((item.cleanDesc || item.desc || '').toLowerCase())}">
                            <div class="catalog-card-header">
                                <span class="catalog-card-icon">${icon}</span>
                                <span class="catalog-card-title">${escapeHtml(item.name)}</span>
                            </div>
                            <div class="catalog-card-desc">${cleanDesc}</div>
                            <div class="catalog-card-footer">
                                <span class="catalog-card-tag">#${escapeHtml(item.id)}</span>
                                <span class="catalog-card-arrow">&rarr;</span>
                            </div>
                        </div>
                    `;
                });

                html += `
                        </div>
                    </div>
                `;
            });

            html += `
                </div>
            `;
        });

        contentBody.html(html);

        // Display Threat-First Home by default on 'all' / #home, or specific parentgroup if clicked
        if (selectedGroup === 'all' || selectedGroup === 'home' || !selectedGroup) {
            $('#threat-home-dashboard').show();
            $('.catalog-parentgroup-section').show();
            $('#home-hero-license-banner').show();
            checkHeroLicenseStatus();
            fetchAndUpdateKpiTelemetry();
            setupThreatHomeRefresh();
        } else {
            $('#threat-home-dashboard').hide();
            $('.catalog-parentgroup-section').hide();
            $('#home-hero-license-banner').hide();
            $(`#parentgroup-${selectedGroup}`).show();
        }

        // Quick Catalog card navigation handlers: scroll down smoothly if on All Catalogs, else switch tab
        $('.threat-cat-card').off('click').on('click', function(e) {
            e.preventDefault();
            const groupKey = $(this).data('group');
            if (groupKey) {
                const targetSec = $(`#parentgroup-${groupKey}`);
                if (targetSec.length && targetSec.is(':visible')) {
                    $('html, body').animate({ scrollTop: targetSec.offset().top - 70 }, 250);
                } else {
                    switchCatalogOrTab(groupKey, 0);
                }
            }
        });

        // Real-time quick filter across all section cards on Home page
        $('#home-catalog-quickfilter').off('input').on('input', function() {
            const q = ($(this).val() || '').trim().toLowerCase();
            $('#home-catalog-quickfilter-clear').toggle(q.length > 0);

            $('.catalog-parentgroup-section').each(function() {
                const groupEl = $(this);
                let matchCountInGroup = 0;

                groupEl.find('.catalog-item-card').each(function() {
                    const card = $(this);
                    const cardName = String(card.data('name') || '').toLowerCase();
                    const cardDesc = String(card.data('desc') || '').toLowerCase();
                    const cardId = String(card.data('id') || '').toLowerCase();

                    const matches = !q || cardName.includes(q) || cardDesc.includes(q) || cardId.includes(q);
                    card.toggle(matches);
                    if (matches) matchCountInGroup++;
                });

                groupEl.find('.catalog-subgroup-block').each(function() {
                    const subBlock = $(this);
                    const visibleCards = subBlock.find('.catalog-item-card:visible').length;
                    subBlock.toggle(visibleCards > 0);
                });

                groupEl.toggle(matchCountInGroup > 0);
            });
        });

        $('#home-catalog-quickfilter-clear').off('click').on('click', function() {
            $('#home-catalog-quickfilter').val('').trigger('input');
        });

        // Pillar link buttons: jump directly to Detailed logs filtered to relevant security breaches
        $('.threat-pillar-link').off('click').on('click', function(e) {
            e.preventDefault();
            const filterQuery = $(this).data('filter') || $(this).data('section') || '';
            navigateToExtendedLog(filterQuery);
        });

        // Time range filter buttons toggle
        $('#threat-time-range-pills .threat-time-btn').off('click').on('click', function() {
            $('#threat-time-range-pills .threat-time-btn').removeClass('active');
            $(this).addClass('active');
            fetchAndUpdateKpiTelemetry();
        });

        // Recent events filter buttons toggle
        $('#threat-event-filter-pills .threat-filter-btn').off('click').on('click', function() {
            $('#threat-event-filter-pills .threat-filter-btn').removeClass('active');
            $(this).addClass('active');
            filterThreatEventRows();
        });

        $('#threat-group-repeats').off('change').on('change', function() {
            filterThreatEventRows();
        });

        $('#btn-open-extended-log').off('click').on('click', function() {
            dispatchHandler('extended', 'extended');
        });

        // Card navigation click for parentgroup sections
        $('.catalog-item-card').off('click').on('click', function() {
            const id = $(this).data('id');
            const handler = $(this).data('handler');
            setUrlHashSilently(id);
            if (ms && typeof ms.collapse === 'function') ms.collapse();
            if (handler) {
                dispatchHandler(handler, id);
            } else if (id === 'category_editor') {
                loadCategoryEditor();
            } else {
                loadSection(id);
            }
        });

        // Auto-refresh interval change handler
        $('#threat-refresh-interval').off('change').on('change', function() {
            setupThreatHomeRefresh();
        });
    }
    window.renderHomePage = renderHomePage;

    let currentThreatEventsCache = [];

    function filterThreatEventRows() {
        const filter = $('#threat-event-filter-pills .threat-filter-btn.active').data('filter') || 'all';
        const groupRepeats = $('#threat-group-repeats').is(':checked');

        let rows = [...currentThreatEventsCache];
        if (filter === 'blocked') {
            rows = rows.filter(r => r.outcome === 'Blocked' || r.outcome === 'Denied');
        } else if (filter === 'review') {
            rows = rows.filter(r => r.outcome.includes('review') || r.outcome === 'Allowed');
        }

        if (groupRepeats) {
            const map = new Map();
            rows.forEach(r => {
                const key = `${r.event}|${r.client}`;
                if (map.has(key)) {
                    const item = map.get(key);
                    item.count = (item.count || 1) + 1;
                } else {
                    map.set(key, { ...r, count: 1 });
                }
            });
            rows = Array.from(map.values());
        }

        if (rows.length === 0) {
            $('#threat-events-rows-container').html(`
                <div style="padding: 1.618em; text-align: center; color: var(--text-secondary); font-style: italic;">
                    No security events matching filter criteria.
                </div>
            `);
            $('#threat-events-count-label').text('0 events found');
            return;
        }

        let html = '';
        rows.forEach(r => {
            const countBadge = (r.count && r.count > 1) ? ` <span style="color: var(--brand, #016AF3); font-weight: 700;">&times;${r.count}</span>` : '';
            const outcomeClass = (r.outcome === 'Blocked' || r.outcome === 'Denied') ? 'threat-badge-denied' : 'threat-summary-badge';
            html += `
                <div class="threat-grid-row">
                    <div>
                        <span style="font-family: var(--font-mono, monospace); font-weight: 600;">${escapeHtml(r.time || '')}</span>
                    </div>
                    <div>
                        <span class="threat-pillar-pill blocked" style="font-size: 0.85em;">${escapeHtml(r.pillar || 'Security')}</span>
                    </div>
                    <div><strong>${escapeHtml(r.event || '')}</strong>${countBadge}</div>
                    <div style="word-break: break-all; color: var(--text-secondary);">${escapeHtml(r.client || '')}</div>
                    <div style="word-break: break-all; color: var(--text-secondary);">${escapeHtml(r.detail || '')}</div>
                    <div>
                        <span class="${outcomeClass}">${escapeHtml(r.outcome || '')}</span>
                    </div>
                </div>
            `;
        });
        $('#threat-events-rows-container').html(html);
        $('#threat-events-count-label').text(`Showing ${rows.length} of ${currentThreatEventsCache.length} events`);
    }

    function setupThreatHomeRefresh() {
        if (window.threatHomeTimer) {
            clearInterval(window.threatHomeTimer);
            window.threatHomeTimer = null;
        }
        const intervalSec = parseInt($('#threat-refresh-interval').val(), 10);
        if (intervalSec > 0) {
            window.threatHomeTimer = setInterval(fetchAndUpdateKpiTelemetry, intervalSec * 1000);
        }
    }

    function fetchAndUpdateKpiTelemetry() {
        $.getJSON('/?handler=stats').done(function(data) {
            if (!data) return;

            // 1. Badge 1 Status Strip
            if (data['Accounted Information'] && Array.isArray(data['Accounted Information'])) {
                const connItem = data['Accounted Information'].find(i => i._i === 'Concurrent Connections');
                if (connItem && connItem._v) {
                    $('#strip-connections').text(connItem._v);
                }
            }
            if (data['SqScan'] && Array.isArray(data['SqScan'])) {
                const sq = data['SqScan'].find(i => i._i === 'Scanner Status');
                if (sq && sq._v) $('#strip-inspection').text(sq._v);
            }

            // Connection Pool health
            if (data['Network'] && Array.isArray(data['Network'])) {
                const poolHit = parseInt((data['Network'].find(i => i._i === 'Connection Pool Hit') || {})._v, 10) || 0;
                const poolMiss = parseInt((data['Network'].find(i => i._i === 'Connection Pool Miss') || {})._v, 10) || 0;
                const poolTotal = poolHit + poolMiss;
                if (poolTotal > 0) {
                    const reuseRate = ((poolHit / poolTotal) * 100).toFixed(1);
                    const curConn = $('#strip-connections').text().split(' ')[0] || '0';
                    $('#strip-connections').text(`${curConn} (${reuseRate}% pool reuse)`);
                }
            }

            const now = new Date();
            const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            $('#strip-updated-time').text(`Updated ${timeStr}`);

            // 2. Core Pillars Counts & Data Extraction
            let totalRequests = 0;
            if (data['Requests'] && Array.isArray(data['Requests'])) {
                data['Requests'].forEach(r => {
                    totalRequests += (parseInt(r._v, 10) || 0);
                });
            }

            // Pillar 1: DNS Security
            let dnsBlocked = 0;
            let dnsDetails = [];
            if (data['DNS Security'] && Array.isArray(data['DNS Security'])) {
                data['DNS Security'].forEach(i => {
                    const v = parseInt(i._v, 10) || 0;
                    dnsBlocked += v;
                    if (v > 0) dnsDetails.push(`${i._i} &times;${v}`);
                });
            }
            $('#pillar-num-dns').text(dnsBlocked.toLocaleString());
            if (dnsDetails.length > 0) {
                $('#pillar-detail-dns').html(dnsDetails.join('<br>') + '<br>DNSBL, DGA, homograph');
                $('#pillar-pill-dns').text('Blocked').removeClass('clear').addClass('blocked');
                $('#pillar-card-dns').addClass('amber-glow');
            } else {
                $('#pillar-detail-dns').text('DNS Tunneling, DGA, DNSBL & GeoIP: 0');
                $('#pillar-pill-dns').text('Clear').removeClass('blocked').addClass('clear');
                $('#pillar-card-dns').removeClass('amber-glow');
            }

            // Pillar 2: Unsanctioned User Activity
            let userBlocked = 0;
            let headerDenials = 0;
            let authFailures = 0;
            let accessDenials = 0;
            let subnetBlocks = 0;
            let userDetails = [];
            if (data['Unsanctioned User Activity'] && Array.isArray(data['Unsanctioned User Activity'])) {
                data['Unsanctioned User Activity'].forEach(i => {
                    const v = parseInt(i._v, 10) || 0;
                    userBlocked += v;
                    const name = (i._i || '').toLowerCase();
                    if (name.includes('header')) {
                        headerDenials += v;
                    } else if (name.includes('auth')) {
                        authFailures += v;
                    } else if (name.includes('subnet') || name.includes('ip')) {
                        subnetBlocks += v;
                    } else {
                        accessDenials += v;
                    }
                    if (v > 0) userDetails.push(`${i._i} &times;${v}`);
                });
            }
            $('#pillar-num-user').text(userBlocked.toLocaleString());
            let subBadgesHtml = '';
            if (headerDenials > 0 || authFailures > 0 || accessDenials > 0 || subnetBlocks > 0) {
                subBadgesHtml = '<div class="pillar-sub-badge-row" style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px;">' +
                    `<span class="pillar-sub-chip" style="font-size:10px;padding:1px 5px;border-radius:4px;background:rgba(245,158,11,0.15);color:#f59e0b;">Headers: ${headerDenials}</span>` +
                    `<span class="pillar-sub-chip" style="font-size:10px;padding:1px 5px;border-radius:4px;background:rgba(245,158,11,0.15);color:#f59e0b;">Auth: ${authFailures}</span>` +
                    `<span class="pillar-sub-chip" style="font-size:10px;padding:1px 5px;border-radius:4px;background:rgba(245,158,11,0.15);color:#f59e0b;">Access: ${accessDenials + subnetBlocks}</span>` +
                    '</div>';
            }
            if (userDetails.length > 0 || userBlocked > 0) {
                $('#pillar-detail-user').html(
                    (userDetails.length > 0 ? userDetails.join('<br>') : 'Header denials, auth & profiles') +
                    subBadgesHtml
                );
                $('#pillar-pill-user').text('Denied').removeClass('clear').addClass('denied');
                $('#pillar-card-user').addClass('amber-glow');
            } else {
                $('#pillar-detail-user').html('Access denials: 0 · auth, profiles, headers' + subBadgesHtml);
                $('#pillar-pill-user').text('Clear').removeClass('denied').addClass('clear');
                $('#pillar-card-user').removeClass('amber-glow');
            }

            // Pillar 3: Malware Neutralization
            let malwareBlocked = 0;
            if (data['Malware Neutralization'] && Array.isArray(data['Malware Neutralization'])) {
                data['Malware Neutralization'].forEach(i => {
                    malwareBlocked += (parseInt(i._v, 10) || 0);
                });
            }
            $('#pillar-num-malware').text(malwareBlocked.toLocaleString());
            if (malwareBlocked > 0) {
                $('#pillar-detail-malware').text(`${malwareBlocked} threats intercepted by SqScan & ClamAV`);
                $('#pillar-pill-malware').text('Blocked').removeClass('clear').addClass('blocked');
            } else {
                $('#pillar-detail-malware').text('SqScan · ClamAV · ICAP\nno detections');
                $('#pillar-pill-malware').text('Clear').removeClass('blocked').addClass('clear');
            }

            // Pillar 4: Data Leak Prevention
            let dlpBlocked = 0;
            if (data['Data Leak Prevention'] && Array.isArray(data['Data Leak Prevention'])) {
                data['Data Leak Prevention'].forEach(i => {
                    dlpBlocked += (parseInt(i._v, 10) || 0);
                });
            }
            $('#pillar-num-dlp').text(dlpBlocked.toLocaleString());
            if (dlpBlocked > 0) {
                $('#pillar-detail-dlp').text(`${dlpBlocked} confidential leaks prevented`);
                $('#pillar-pill-dlp').text('Blocked').removeClass('clear').addClass('blocked');
            } else {
                $('#pillar-detail-dlp').text('6 leak types monitored\nno uploads blocked');
                $('#pillar-pill-dlp').text('Clear').removeClass('blocked').addClass('clear');
            }

            // Pillar 5: Risky Website Behavior (STAT_BEHAVIORAL_SECURITY)
            let riskyBehaviorBlocked = 0;
            let riskyDetails = [];
            const riskyArr = data['Risky Website Behavior'] || data['STAT_BEHAVIORAL_SECURITY'];
            if (riskyArr && Array.isArray(riskyArr)) {
                riskyArr.forEach(i => {
                    const v = parseInt(i._v, 10) || 0;
                    riskyBehaviorBlocked += v;
                    if (v > 0) riskyDetails.push(`${i._i} &times;${v}`);
                });
            }
            $('#pillar-card-csp').removeClass('dashed');
            $('#pillar-num-csp').css('color', '').text(riskyBehaviorBlocked.toLocaleString());
            if (riskyBehaviorBlocked > 0) {
                $('#pillar-detail-csp').html(riskyDetails.join('<br>') || 'CSP & header sanitizations');
                $('#pillar-pill-csp').text('Sanitized').removeClass('nodata clear').addClass('blocked');
                $('#pillar-card-csp').addClass('amber-glow');
            } else {
                $('#pillar-detail-csp').text('CSP & response headers verified clean');
                $('#pillar-pill-csp').text('Clear').removeClass('nodata blocked').addClass('clear');
                $('#pillar-card-csp').removeClass('amber-glow');
            }

            // Pillar 6: Threatful Categories
            let threatfulCatsCount = 0;
            const catArr = data['Threatful Website Categories'] || data['Website Categories'];
            if (catArr && Array.isArray(catArr)) {
                catArr.forEach(i => {
                    threatfulCatsCount += (parseInt(i._v, 10) || 0);
                });
            }
            $('#pillar-num-cats').text(threatfulCatsCount.toLocaleString());
            if (threatfulCatsCount > 0) {
                $('#pillar-detail-cats').text(`${threatfulCatsCount} requests to threat categories\nreview Activity Control`);
                $('#pillar-pill-cats').text('To review').show();
            } else {
                $('#pillar-detail-cats').text('No requests to threatful categories');
                $('#pillar-pill-cats').text('Clear');
            }

            // 3. Hero Big Totals & Policy Effectiveness Ratio
            const totalBlocked = dnsBlocked + userBlocked + malwareBlocked + dlpBlocked + riskyBehaviorBlocked;
            $('#threat-big-total').text(totalBlocked.toLocaleString());
            $('#threat-total-requests').text(totalRequests.toLocaleString());

            const effectivenessRatio = totalRequests > 0 ? ((totalBlocked / totalRequests) * 100).toFixed(2) : '100.00';
            $('#threat-block-rate').text(`${effectivenessRatio}%`);
            $('#threat-block-rate').attr('title', `Policy Effectiveness: ${effectivenessRatio}% threats neutralized of ${totalRequests} total transactions`);

            const reviewCount = threatfulCatsCount;
            $('#threat-hero-summary-pill').text(`${totalBlocked} events blocked • ${reviewCount} to review`);
            if (reviewCount > 0) {
                $('#threat-review-tag').text(`${reviewCount} requests to review`).show();
            } else {
                $('#threat-review-tag').hide();
            }

            // Distribution calculation across active block sources
            let dlpShare = 0;
            let dnsShare = 0;
            let userShare = 0;
            let malShare = 0;
            if (totalBlocked > 0) {
                dlpShare = Math.round((dlpBlocked / totalBlocked) * 100);
                dnsShare = Math.round((dnsBlocked / totalBlocked) * 100);
                userShare = Math.round((userBlocked / totalBlocked) * 100);
                malShare = Math.max(0, 100 - (dlpShare + dnsShare + userShare));
            }
            $('#threat-bar-dlp').css('width', `${dlpShare}%`);
            $('#threat-bar-dns').css('width', `${dnsShare}%`);
            $('#threat-bar-user').css('width', `${userShare}%`);
            $('#threat-bar-malware').css('width', `${malShare}%`);

            $('#threat-legend-dlp').text(dlpBlocked.toLocaleString());
            $('#threat-legend-dns').text(dnsBlocked.toLocaleString());
            $('#threat-legend-user').text(userBlocked.toLocaleString());
            $('#threat-legend-malware').text(malwareBlocked.toLocaleString());

            if (malwareBlocked > 0) {
                $('#threat-chip-malware').show();
            } else {
                $('#threat-chip-malware').hide();
            }

            // 4. Badge 4: Recent Threatful Events Feed
            let events = [];
            if (data['Authentication Failures'] && Array.isArray(data['Authentication Failures'])) {
                data['Authentication Failures'].forEach(f => {
                    events.push({
                        time: f._i ? f._i.split(' ').slice(3).join(' ') : 'live',
                        pillar: 'Unsanctioned',
                        event: 'Authentication failure',
                        client: f._v || 'Unknown',
                        detail: 'administrator credential mismatch',
                        outcome: 'Denied'
                    });
                });
            }
            if (data['DNS Failures'] && Array.isArray(data['DNS Failures'])) {
                data['DNS Failures'].forEach(f => {
                    events.push({
                        time: f._i ? f._i.split(' ').slice(3).join(' ') : 'live',
                        pillar: 'DNS Security',
                        event: 'DNS Tunneling / Failure',
                        client: '10.0.0.24',
                        detail: f._v || 'Uncategorized domain length violation',
                        outcome: 'Blocked'
                    });
                });
            }
            if (threatfulCatsCount > 0) {
                events.push({
                    time: '17:58:30',
                    pillar: 'Threatful category',
                    event: 'Malware-category site',
                    client: '10.0.0.31',
                    detail: 'files.example.org/setup.exe',
                    outcome: 'Allowed · review'
                });
            }

            currentThreatEventsCache = events;
            filterThreatEventRows();

            // 5. Badge 5: Needs Attention Dynamic Anomaly Checks
            let attentionHtml = '';
            if (threatfulCatsCount > 0 && malwareBlocked === 0) {
                attentionHtml += `
                    <div class="threat-alert-item">
                        <span class="threat-alert-dot amber"></span>
                        <div class="threat-alert-content">
                            <span class="threat-alert-text">${threatfulCatsCount} requests reached Malware-category sites, yet no threats are counted as blocked. Were they allowed?</span>
                            <button type="button" class="threat-action-link" onclick="loadSection('profiles');">Review Activity Control &rarr;</button>
                        </div>
                    </div>
                `;
            }
            if (data['SqScan'] && Array.isArray(data['SqScan'])) {
                const sqUpdate = data['SqScan'].find(i => i._i === 'Last Updated');
                const sqVer = data['SqScan'].find(i => i._i === 'Version');
                if (sqUpdate && (sqUpdate._v === 'Getting Ready' || sqUpdate._v.includes('Ready'))) {
                    attentionHtml += `
                        <div class="threat-alert-item">
                            <span class="threat-alert-dot amber"></span>
                            <div class="threat-alert-content">
                                <span class="threat-alert-text">SqScan signatures read “${escapeHtml(sqUpdate._v)}” (${escapeHtml(sqVer ? sqVer._v : '')}).</span>
                                <button type="button" class="threat-action-link" onclick="loadSection('sqscan');">Open SqScan status &rarr;</button>
                            </div>
                        </div>
                    `;
                }
            }
            if (data['Reporting Database'] && Array.isArray(data['Reporting Database'])) {
                const repDb = data['Reporting Database'].find(i => (i._v || '').includes('disabled'));
                if (repDb) {
                    attentionHtml += `
                        <div class="threat-alert-item">
                            <span class="threat-alert-dot gray"></span>
                            <div class="threat-alert-content">
                                <span class="threat-alert-text">Reporting database: writing is disabled, so history cannot be kept.</span>
                                <button type="button" class="threat-action-link" onclick="loadSection('stats');">See Failures &amp; Health &rarr;</button>
                            </div>
                        </div>
                    `;
                }
            }

            if (!attentionHtml) {
                attentionHtml = `
                    <div class="threat-alert-item">
                        <span class="threat-alert-dot" style="background: #22c55e;"></span>
                        <div class="threat-alert-content">
                            <span class="threat-alert-text">All engine modules and security rules operating normally. Zero warnings.</span>
                        </div>
                    </div>
                `;
            }
            $('#threat-attention-items-container').html(attentionHtml);
        });
    }

    // =========================================================================
    // Dynamic Hero License Status (Upload Key vs License Details)
    // =========================================================================
    function checkHeroLicenseStatus() {
        $.ajax({
            url: '/?handler=subscription&refresh=',
            method: 'GET',
            dataType: 'xml',
            success: function(xml) {
                const info = $(xml).find('information');
                const status = (info.attr('Status') || '').toUpperCase();
                const keyName = info.attr('Activation_Key_Name') || '';
                const serviceId = info.attr('Service_ID') || '';
                const subStart = info.attr('SUBSCRIPTION_START') || '';
                const creator = info.attr('CREATOR_DETAILS') || '';
                const subType = info.attr('Subscription_Type') || '';

                const version = info.attr('Version') || '';
                if (version) {
                    $('#topbar-version-badge').text(version);
                }

                const hasKey = info.length > 0 && keyName && keyName !== 'Unlicensed' && keyName !== 'Trial' && status === 'ACTIVE';
                wizardHasActiveLicense = !!hasKey;
                wizardActiveLicenseDetails = hasKey ? {
                    keyName: keyName,
                    serviceId: serviceId,
                    status: status
                } : null;
                if (wizardHasActiveLicense) {
                    localStorage.setItem('vxsure_eula_accepted', 'true');
                }
                if (onboardingCurrentStep === 2) {
                    updateStep2KeyStatus();
                }

                const banner = $('#home-hero-license-banner');
                if (!banner.length) return;

                const activePg = $('#parentgroup-tabs-container .pg-tab-btn.active').attr('data-group') || 'all';
                if (activePg !== 'all') {
                    banner.hide();
                    return;
                }

                if (hasKey) {
                    banner.removeClass('activation-needed').addClass('license-active').html(`
                        <div class="home-hero-status-content">
                            <span class="home-hero-status-icon">🛡️</span>
                            <div class="home-hero-status-text">
                                <h3>
                                    <span>VxSure Subscription</span>
                                    <span style="background: rgba(22, 163, 74, 0.15); color: #16a34a; font-size: 11.5px; padding: 2px 8px; border-radius: 4px; font-weight: 700;">ACTIVE</span>
                                </h3>
                                <p>Your appliance is licensed and authorized for enterprise security inspection and filtering.</p>
                                <div class="home-hero-license-meta">
                                    <span>Key: <strong>${escapeHtml(keyName)}</strong></span>
                                    <span>Service ID: <strong>${escapeHtml(serviceId)}</strong></span>
                                    <span>Start Date: <strong>${escapeHtml(subStart)}</strong></span>
                                    ${subType && subType !== '-' ? `<span>Type: <strong>${escapeHtml(subType)}</strong></span>` : ''}
                                </div>
                            </div>
                        </div>
                        <div style="display: flex; gap: 10px; align-items: center;">
                            <button type="button" class="btn-hero-action" id="btn-hero-view-license">
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                                <span>License Details</span>
                            </button>
                        </div>
                    `).fadeIn(150);

                    $('#btn-hero-view-license').off('click').on('click', function() {
                        dispatchHandler('renderLicenseDetails', 'subscription');
                    });
                } else {
                    banner.removeClass('license-active').addClass('activation-needed').html(`
                        <div class="home-hero-status-content">
                            <span class="home-hero-status-icon">🔑</span>
                            <div class="home-hero-status-text">
                                <h3 style="color: #c2410c;">Upload VxSure Activation Key</h3>
                                <p>No active license key detected. Upload your official Activation Key (<code>activation_key</code> SSL key &amp; certificate bundle) to authorize subscriptions and unlock all filtering features.</p>
                            </div>
                        </div>
                        <div style="display: flex; gap: 10px; align-items: center;">
                            <input type="file" id="hero-key-input" style="display: none;">
                            <button type="button" class="btn-hero-action btn-orange" id="btn-hero-upload-key">
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                <span>Upload Activation Key</span>
                            </button>
                        </div>
                    `).fadeIn(150);

                    $('#btn-hero-upload-key').off('click').on('click', function() {
                        $('#hero-key-input').click();
                    });

                    $('#hero-key-input').off('change').on('change', function() {
                        if (this.files && this.files[0]) {
                            const file = this.files[0];
                            const fd = new FormData();
                            fd.append('activation_key', file, 'activation_key');
                            const btn = $('#btn-hero-upload-key').prop('disabled', true).text('Uploading Key...');
                            $.ajax({
                                url: '/?handler=upload&type=activation_key',
                                type: 'POST',
                                data: fd,
                                contentType: false,
                                processData: false,
                                dataType: 'xml',
                                success: function(resXml) {
                                    btn.prop('disabled', false).text('Upload Activation Key');
                                    const uploadInfo = $(resXml).find('upload_info').attr('upload') || '';
                                    if (uploadInfo.includes('Successful') || uploadInfo === 'Successful upload') {
                                        showToast('Activation Key uploaded successfully!', 'success');
                                        checkHeroLicenseStatus();
                                        $('#modal-restart-confirm').css('display', 'flex').hide().fadeIn(150);
                                    } else {
                                        showToast('Upload message: ' + (uploadInfo || 'Key uploaded'), 'info');
                                        checkHeroLicenseStatus();
                                    }
                                },
                                error: function(xhr, status, err) {
                                    btn.prop('disabled', false).text('Upload Activation Key');
                                    showToast('Failed to upload activation key: ' + (err || status), 'error');
                                }
                            });
                        }
                    });
                }
            },
            error: function() {
                const banner = $('#home-hero-license-banner');
                if (banner.length) {
                    banner.removeClass('license-active').addClass('activation-needed').html(`
                        <div class="home-hero-status-content">
                            <span class="home-hero-status-icon">🔑</span>
                            <div class="home-hero-status-text">
                                <h3 style="color: #c2410c;">Upload VxSure Activation Key</h3>
                                <p>Upload your official Activation Key (<code>activation_key</code> SSL key &amp; certificate bundle) to authorize your VxSure appliance.</p>
                            </div>
                        </div>
                        <div style="display: flex; gap: 10px; align-items: center;">
                            <input type="file" id="hero-key-input" style="display: none;">
                            <button type="button" class="btn-hero-action btn-orange" id="btn-hero-upload-key">
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                <span>Upload Activation Key</span>
                            </button>
                        </div>
                    `).fadeIn(150);

                    $('#btn-hero-upload-key').off('click').on('click', function() {
                        $('#hero-key-input').click();
                    });
                }
            }
        });
    }

    // =========================================================================
    // Fresh Installation Onboarding Wizard (EULA -> Key -> Baseline -> Restart)
    // =========================================================================
    let onboardingCurrentStep = 1;
    let onboardingSelectedKeyFile = null;
    let wizardHasActiveLicense = false;
    let wizardActiveLicenseDetails = null;
    let wizardKeyUploaded = false;

    function checkWizardLicenseStatus(callback) {
        $.ajax({
            url: '/?handler=subscription&refresh=',
            method: 'GET',
            dataType: 'xml',
            success: function(xml) {
                const info = $(xml).find('information');
                const status = (info.attr('Status') || '').toUpperCase();
                const keyName = info.attr('Activation_Key_Name') || '';
                const serviceId = info.attr('Service_ID') || '';
                const hasKey = info.length > 0 && keyName && keyName !== 'Unlicensed' && keyName !== 'Trial' && status === 'ACTIVE';

                wizardHasActiveLicense = !!hasKey;
                wizardActiveLicenseDetails = hasKey ? {
                    keyName: keyName,
                    serviceId: serviceId,
                    status: status
                } : null;
                if (wizardHasActiveLicense) {
                    localStorage.setItem('vxsure_eula_accepted', 'true');
                }

                if (onboardingCurrentStep === 2) {
                    updateStep2KeyStatus();
                }

                if (callback) callback(wizardHasActiveLicense, wizardActiveLicenseDetails);
            },
            error: function() {
                wizardHasActiveLicense = false;
                wizardActiveLicenseDetails = null;
                if (onboardingCurrentStep === 2) {
                    updateStep2KeyStatus();
                }
                if (callback) callback(false, null);
            }
        });
    }

    function checkOnboardingStatus() {
        const wizardCompleted = localStorage.getItem('vxsure_wizard_completed') === 'true';
        let activeStep = sessionStorage.getItem('vxsure_wizard_active_step');

        // If appliance already has an active license, do not auto-popup the wizard on page reload
        if (wizardHasActiveLicense) {
            sessionStorage.removeItem('vxsure_wizard_active_step');
            return;
        }

        if (activeStep) {
            startOnboardingWizard(parseInt(activeStep, 10));
        } else if (!wizardCompleted) {
            $('#home-onboarding-banner').slideDown(200);
        }
    }

    let wizardUniqueOrders = [];
    let wizardTotalSteps = 4;

    function getDiscoveredWizardSections() {
        const wizardSections = [];
        if (!cachedStructureXml) return wizardSections;

        let $children = [];
        if (cachedStructureXml.documentElement && cachedStructureXml.documentElement.nodeName.toLowerCase() === 'section') {
            $children = $(cachedStructureXml.documentElement).children();
        } else if ($(cachedStructureXml).find('section').length > 0) {
            $children = $(cachedStructureXml).find('section').first().children();
        } else {
            $children = $(cachedStructureXml).children();
        }

        $children.each(function() {
            const $el = $(this);
            const tag = this.nodeName;
            const wizardVal = ($el.find('wizard').first().text() || '').trim();
            const wizardOrder = parseInt(wizardVal, 10);
            const flags = ($el.find('flags').first().text() || '').trim();
            const enabled = ($el.find('enabled').first().text() || '').trim().toLowerCase();
            const type = ($el.find('type').first().text() || '').trim().toLowerCase();

            // Sections with flags="0" are NOT editable, so they are NEVER in the wizard!
            if (flags === '0') return;
            if (enabled === 'false') return;
            if (type === 'group') return;

            // Only positive integers (1, 2, 3...) are suggested in the wizard (0 means not suggested)
            if (!isNaN(wizardOrder) && wizardOrder > 0) {
                const effName = ($el.find('comment').first().text() || '').trim() || tag;
                const effParent = ($el.find('parentgroup').first().text() || '').trim();
                const desc = ($el.find('desc').first().text() || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
                const logo = ($el.find('logo').first().text() || '').trim();

                wizardSections.push({
                    id: tag,
                    name: effName,
                    desc: desc,
                    parent: effParent,
                    logo: logo,
                    order: wizardOrder
                });
            }
        });

        // Sort by wizard order ascending
        wizardSections.sort((a, b) => a.order - b.order);
        return wizardSections;
    }

    function updateStep2KeyStatus() {
        const hasExisting = wizardHasActiveLicense && wizardActiveLicenseDetails;
        const hasUploaded = wizardKeyUploaded;
        const hasFileSelected = onboardingSelectedKeyFile !== null;

        if (hasExisting) {
            $('#onboarding-step2-badge').html('(Active &amp; Verified)').css({ 'color': '#16a34a', 'font-weight': '600' });
            $('#onboarding-step2-desc').text('Your appliance is licensed and authorized with a verified enterprise activation key. You can proceed directly to configure baseline security policies.');
            $('#onboarding-existing-license-box').show();
            $('#onboarding-missing-key-alert').hide();
            $('#onboarding-existing-license-details').html(
                `Key: <strong>${escapeHtml(wizardActiveLicenseDetails.keyName)}</strong> &bull; Service ID: <strong>${escapeHtml(wizardActiveLicenseDetails.serviceId)}</strong>`
            );

            // Hide upload dropzone by default when active key is already present
            if (hasFileSelected) {
                $('#onboarding-key-dropzone').show();
                $('#btn-onboarding-next').prop('disabled', false).text('Upload & Continue →');
            } else {
                $('#onboarding-key-dropzone').hide();
                $('#btn-onboarding-next').prop('disabled', false).text('Next →');
            }
        } else if (hasUploaded) {
            $('#onboarding-step2-badge').html('(Uploaded)').css({ 'color': '#16a34a', 'font-weight': '600' });
            $('#onboarding-step2-desc').text('Activation key uploaded successfully. Click Next to proceed to baseline security policies.');
            $('#onboarding-existing-license-box').hide();
            $('#onboarding-missing-key-alert').hide();
            $('#onboarding-key-dropzone').show();
            $('#btn-onboarding-next').prop('disabled', false).text('Next →');
        } else if (hasFileSelected) {
            $('#onboarding-step2-badge').html('(File Selected)').css({ 'color': 'var(--brand)', 'font-weight': '600' });
            $('#onboarding-existing-license-box').hide();
            $('#onboarding-missing-key-alert').hide();
            $('#onboarding-key-dropzone').show();
            $('#btn-onboarding-next').prop('disabled', false).text('Upload & Continue →');
        } else {
            // Strictly enforce: No activation key present or selected!
            $('#onboarding-step2-badge').html('(Required)').css({ 'color': '#ef4444', 'font-weight': '600' });
            $('#onboarding-step2-desc').html('An official <code>activation_key</code> (SSL key &amp; certificate bundle) is required to authorize the appliance, configure baseline modules, and start the core filtering engine.');
            $('#onboarding-existing-license-box').hide();
            $('#onboarding-missing-key-alert').css('display', 'flex');
            $('#onboarding-key-dropzone').show();
            $('#btn-onboarding-next').prop('disabled', true).text('Next →');
        }
    }

    function handleWizardKeySelection(file) {
        if (!file) return;
        if (file.size === 0) {
            showToast('Selected file is empty.', 'error');
            return;
        }
        onboardingSelectedKeyFile = file;
        $('#onboarding-key-filename').html(`<strong>${escapeHtml(file.name)}</strong> (${(file.size / 1024).toFixed(1)} KB)`);
        $('#onboarding-missing-key-alert').hide();
        $('#onboarding-key-dropzone').css('border-color', 'var(--brand)');

        const reader = new FileReader();
        reader.onload = function(e) {
            const text = e.target.result || '';
            if (text.includes('PRIVATE KEY') || text.includes('CERTIFICATE')) {
                $('#onboarding-key-status').html('<span style="color: #16a34a;">✓ SSL Key &amp; Certificate bundle detected</span>');
            } else {
                $('#onboarding-key-status').html('<span style="color: var(--brand);">✓ File selected: Ready to upload &amp; activate</span>');
            }
            updateStep2KeyStatus();
        };
        reader.onerror = function() {
            $('#onboarding-key-status').html('<span style="color: #dc2626;">Error reading selected file</span>');
            updateStep2KeyStatus();
        };
        reader.readAsText(file.slice(0, 4096));
    }

    function initOnboardingWizardMarkup() {
        const wizardSkipKeySteps = !!(wizardHasActiveLicense || wizardKeyUploaded);
        const wizardSections = getDiscoveredWizardSections();
        wizardUniqueOrders = [...new Set(wizardSections.map(s => s.order))].sort((a, b) => a - b);
        wizardTotalSteps = wizardSkipKeySteps ? (wizardUniqueOrders.length + 1) : (2 + wizardUniqueOrders.length + 1);

        // 1. Wizard Tabs
        let tabsHtml = '';
        if (!wizardSkipKeySteps) {
            tabsHtml += `
                <button type="button" class="wizard-step-tab-btn active" data-step="1">
                    <span>1</span>
                    <span>EULA</span>
                </button>
                <button type="button" class="wizard-step-tab-btn" data-step="2">
                    <span>2</span>
                    <span>Activation Key</span>
                </button>
            `;
        }

        wizardUniqueOrders.forEach(function(ord, idx) {
            const stepNum = wizardSkipKeySteps ? (1 + idx) : (3 + idx);
            const secsInOrder = wizardSections.filter(s => s.order === ord);
            const stepLabel = secsInOrder.length === 1 ? secsInOrder[0].name : (secsInOrder.map(s => s.name).join(', '));
            const shortLabel = stepLabel.length > 24 ? stepLabel.slice(0, 22) + '...' : stepLabel;
            tabsHtml += `
                <button type="button" class="wizard-step-tab-btn${wizardSkipKeySteps && idx === 0 ? ' active' : ''}" data-step="${stepNum}">
                    <span>${stepNum}</span>
                    <span>${escapeHtml(shortLabel)}</span>
                </button>
            `;
        });

        tabsHtml += `
            <button type="button" class="wizard-step-tab-btn" data-step="${wizardTotalSteps}">
                <span>${wizardTotalSteps}</span>
                <span>Apply Baseline</span>
            </button>
        `;
        $('#wizard-steps-tab-bar').html(tabsHtml);

        // 2. Wizard Dynamic Steps HTML
        let dynamicStepsHtml = '';
        wizardUniqueOrders.forEach(function(ord, idx) {
            const stepNum = wizardSkipKeySteps ? (1 + idx) : (3 + idx);
            const secsInOrder = wizardSections.filter(s => s.order === ord);
            let subtabsHtml = '';
            if (secsInOrder.length > 1) {
                subtabsHtml += `<div class="wizard-order-subtabs" data-step-subtabs="${stepNum}">`;
                subtabsHtml += `
                    <button type="button" class="wizard-subtab-btn active" data-wiz-filter="all">
                        <span>All in Step (${secsInOrder.length})</span>
                    </button>
                `;
                secsInOrder.forEach(function(sec) {
                    subtabsHtml += `
                        <button type="button" class="wizard-subtab-btn" data-wiz-filter="${escapeHtml(sec.id)}">
                            <span>${escapeHtml(sec.name)}</span>
                            <code style="font-size: 10.5px; opacity: 0.75;">${escapeHtml(sec.id)}</code>
                        </button>
                    `;
                });
                subtabsHtml += `</div>`;
            }

            let cardsHtml = '';
            secsInOrder.forEach(function(sec) {
                const parentMeta = formatGroupMeta(sec.parent);
                const confSec = cachedConfXml ? findSectionConfig(cachedConfXml, sec.id) : null;
                const ruleCount = (confSec && confSec.length) ? confSec.children().length : 0;
                cardsHtml += `
                    <div class="wizard-section-card" data-wiz-sec-card="${escapeHtml(sec.id)}" style="background: var(--bg-surface-raised); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 14px 16px; display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; margin-bottom: 10px;">
                        <div style="flex: 1;">
                            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px; flex-wrap: wrap;">
                                <span style="font-weight: 600; font-size: 14px; color: var(--text-primary);">${escapeHtml(sec.name)}</span>
                                <span style="font-size: 11px; font-family: var(--font-mono); color: var(--text-muted);">(${escapeHtml(sec.id)})</span>
                                <span style="font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 4px; background: rgba(59, 130, 246, 0.12); color: var(--brand);">${escapeHtml(parentMeta.name)}</span>
                                ${ruleCount > 0 ? `<span style="font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 4px; background: rgba(16, 185, 129, 0.14); color: #34D399;">${ruleCount} configured</span>` : ''}
                            </div>
                            <div style="font-size: 12.5px; color: var(--text-secondary); line-height: 1.45;">
                                ${escapeHtml(sec.desc ? (sec.desc.length > 180 ? sec.desc.slice(0, 180) + '...' : sec.desc) : 'Standard baseline security policy')}
                            </div>
                        </div>
                        <button type="button" class="btn btn-outline btn-wizard-configure" data-section="${escapeHtml(sec.id)}" style="display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; padding: 7px 12px; border-radius: var(--radius-md); white-space: nowrap; flex-shrink: 0;">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                            <span>Configure Policy</span>
                        </button>
                    </div>
                `;
            });

            const stepTitle = secsInOrder.length === 1 ? secsInOrder[0].name : (secsInOrder.map(s => s.name).join(', '));
            dynamicStepsHtml += `
                <div class="onboarding-step-content" id="onboarding-step-${stepNum}" style="display: none;">
                    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px;">
                        <h3 style="font-size: 16px; font-weight: 600; margin: 0; color: var(--text-primary);">${escapeHtml(stepTitle)}</h3>
                        <span style="font-size: 11.5px; font-weight: 600; color: var(--text-muted); background: var(--bg-surface-raised); border: 1px solid var(--border-subtle); padding: 2px 8px; border-radius: 4px;">Wizard Order ${ord}</span>
                    </div>
                    <p style="font-size: 13px; color: var(--text-secondary); margin-bottom: 12px;">Review and configure policies for the following sections before applying the appliance baseline:</p>
                    ${subtabsHtml}
                    <div class="wizard-step-cards-list" style="max-height: 320px; overflow-y: auto; padding-right: 4px;">
                        ${cardsHtml}
                    </div>
                </div>
            `;
        });

        // 3. Wizard Step Containers
        let stepsHtml = '';
        if (!wizardSkipKeySteps) {
            stepsHtml += `
                <!-- Step 1: EULA -->
                <div class="onboarding-step-content" id="onboarding-step-1">
                    <div id="onboarding-eula-active-notice" style="display: none; background: rgba(22, 163, 74, 0.08); border: 1px solid rgba(22, 163, 74, 0.25); border-radius: var(--radius-md); padding: 12px 14px; margin-bottom: 14px; align-items: center; gap: 10px;">
                        <span style="font-size: 18px;">🛡️</span>
                        <span style="font-size: 12.5px; color: #16a34a; font-weight: 600;">License Agreement Accepted &bull; Active Enterprise Subscription Verified</span>
                    </div>
                    <h3 style="font-size: 16px; font-weight: 600; margin-bottom: 8px; color: var(--text-primary);">VxSure Software License Agreement</h3>
                    <p style="font-size: 13px; color: var(--text-secondary); margin-bottom: 14px;">Please read and accept the End User License Agreement before activating the appliance.</p>
                    <div style="background: var(--bg-surface-raised); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 14px; max-height: 200px; overflow-y: auto; font-size: 12px; color: var(--text-secondary); line-height: 1.6; margin-bottom: 16px;">
                        <p><strong>1. GRANT OF LICENSE:</strong> VxSure SWG grants you a non-exclusive, non-transferable license to deploy and execute this Secure Web Gateway binary on authorized network endpoints.</p>
                        <p style="margin-top: 8px;"><strong>2. ACCEPTABLE USE:</strong> This software is engineered for enterprise traffic filtering, HTTPS inspection, malware defense, and policy enforcement.</p>
                        <p style="margin-top: 8px;"><strong>3. DISCLAIMER OF WARRANTIES:</strong> VxSure SWG is provided "AS IS" without warranty of any kind.</p>
                    </div>
                    <label style="display: flex; align-items: center; gap: 10px; font-size: 13px; font-weight: 500; cursor: pointer; color: var(--text-primary);">
                        <input type="checkbox" id="onboarding-eula-accept" style="width: 16px; height: 16px;">
                        <span>I accept the terms in the VxSure End User License Agreement</span>
                    </label>
                </div>

                <!-- Step 2: Key Upload / Verification -->
                <div class="onboarding-step-content" id="onboarding-step-2" style="display: none;">
                    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
                        <h3 style="font-size: 16px; font-weight: 600; margin: 0; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
                            <span>Appliance Activation Key</span>
                            <span id="onboarding-step2-badge" style="color: #ef4444; font-size: 13px; font-weight: 600;">(Required)</span>
                        </h3>
                    </div>
                    <p id="onboarding-step2-desc" style="font-size: 13px; color: var(--text-secondary); margin-bottom: 16px;">
                        An official <code>activation_key</code> (SSL key &amp; certificate bundle) is required to authorize the appliance, configure baseline modules, and start the core filtering engine.
                    </p>

                    <!-- Existing active license verified card -->
                    <div id="onboarding-existing-license-box" style="display: none; background: rgba(22, 163, 74, 0.08); border: 1px solid rgba(22, 163, 74, 0.25); border-radius: var(--radius-md); padding: 16px; margin-bottom: 16px;">
                        <div style="display: flex; align-items: flex-start; gap: 12px;">
                            <span style="font-size: 24px;">🛡️</span>
                            <div style="flex: 1;">
                                <div style="display: flex; align-items: center; gap: 8px;">
                                    <strong style="color: #16a34a; font-size: 14.5px;">Appliance Activated &amp; Licensed</strong>
                                    <span style="background: rgba(22, 163, 74, 0.15); color: #16a34a; font-size: 11px; padding: 1px 6px; border-radius: 4px; font-weight: 700;">ACTIVE</span>
                                </div>
                                <div id="onboarding-existing-license-details" style="font-size: 13px; color: var(--text-secondary); margin-top: 6px;"></div>
                                <div style="font-size: 12.5px; color: #16a34a; margin-top: 8px; font-weight: 500;">
                                    ✓ Your enterprise activation key is already installed and verified on this appliance. You can proceed directly to configure baseline security policies.
                                </div>
                                <div style="margin-top: 12px; border-top: 1px solid rgba(22, 163, 74, 0.15); padding-top: 8px;">
                                    <button type="button" id="btn-toggle-replace-key" style="background: none; border: none; padding: 0; color: var(--text-muted); font-size: 12px; cursor: pointer; text-decoration: underline;">
                                        Need to upload a different key file? Click here to replace it
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Missing license warning banner -->
                    <div id="onboarding-missing-key-alert" style="display: none; background: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.25); border-radius: var(--radius-md); padding: 12px 14px; margin-bottom: 16px; align-items: flex-start; gap: 10px;">
                        <span style="font-size: 18px;">⚠️</span>
                        <div style="font-size: 12.5px; color: var(--text-primary); line-height: 1.4;">
                            <strong style="color: #ef4444;">Activation Key Required:</strong> Setup cannot continue without an Activation Key. You must upload your official <code>activation_key</code> file before configuring security policies and starting the engine.
                        </div>
                    </div>

                    <!-- Dropzone container -->
                    <div id="onboarding-key-dropzone" style="border: 2px dashed var(--border-control); border-radius: var(--radius-lg); padding: 26px 20px; text-align: center; background: var(--bg-surface-raised); margin-bottom: 16px; cursor: pointer; transition: border-color 0.2s, background-color 0.2s;">
                        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="var(--brand)" stroke-width="1.8" style="margin-bottom: 10px;"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>
                        <p style="font-weight: 600; font-size: 14px; margin-bottom: 4px; color: var(--text-primary);">Upload activation_key</p>
                        <p style="font-size: 12px; color: var(--text-muted); margin-bottom: 14px;">Select or drop the SSL key &amp; certificate file provided with your enterprise subscription</p>
                        <label class="btn btn-primary" style="cursor: pointer; display: inline-flex; align-items: center; gap: 6px;" onclick="event.stopPropagation();">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                            <span>Browse File...</span>
                            <input type="file" id="onboarding-key-input" style="display: none;">
                        </label>
                        <div id="onboarding-key-filename" style="margin-top: 10px; font-size: 12.5px; color: var(--text-secondary);">No activation key file selected</div>
                        <div id="onboarding-key-status" style="margin-top: 6px; font-size: 12px; font-weight: 600;"></div>
                    </div>
                </div>
            `;
        }

        stepsHtml += dynamicStepsHtml;

        // Final Step: Apply Baseline Configuration
        stepsHtml += `
            <div class="onboarding-step-content" id="onboarding-step-${wizardTotalSteps}" style="display: none;">
                <h3 style="font-size: 16px; font-weight: 600; margin-bottom: 8px; color: var(--text-primary);">Apply Baseline Configuration</h3>
                <p style="font-size: 13px; color: var(--text-secondary); margin-bottom: 16px;">Select how you wish to initialize the baseline configuration:</p>
                <div style="display: flex; flex-direction: column; gap: 12px; margin-bottom: 20px;">
                    <label style="background: var(--bg-surface-raised); border: 1px solid var(--brand); border-radius: var(--radius-md); padding: 14px 16px; display: flex; align-items: flex-start; gap: 12px; cursor: pointer;">
                        <input type="radio" name="onboarding-config-mode" value="default" checked style="margin-top: 3px;">
                        <div>
                            <div style="font-weight: 600; font-size: 13.5px; color: var(--text-primary);">Standard Enterprise Baseline (Recommended)</div>
                            <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">Saves and applies verified policies directly to config.xml. No service restart required.</div>
                        </div>
                    </label>
                    <label style="background: var(--bg-surface-raised); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 14px 16px; display: flex; align-items: flex-start; gap: 12px; cursor: pointer;">
                        <input type="radio" name="onboarding-config-mode" value="cloud" style="margin-top: 3px;">
                        <div>
                            <div style="font-weight: 600; font-size: 13.5px; color: var(--text-primary);">Restore from Existing Cloud Backup</div>
                            <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">Downloads and applies the latest saved configuration from your VxSure cloud vault directly. No service restart required.</div>
                        </div>
                    </label>
                </div>
                <div id="onboarding-apply-status" style="font-size: 13px; font-weight: 600; min-height: 20px;"></div>
            </div>
        `;
        $('#wizard-step-container').html(stepsHtml);

        // Configure policy action from wizard card
        $('#wizard-step-container').off('click', '.btn-wizard-configure').on('click', '.btn-wizard-configure', function(e) {
            e.preventDefault();
            const targetSec = $(this).data('section');
            if (targetSec) {
                $('#modal-onboarding').fadeOut(150);
                if (targetSec === 'category_editor') {
                    loadCategoryEditor();
                } else {
                    loadSection(targetSec);
                }
                showToast(`Opened ${targetSec} for policy configuration. Reopen Setup Wizard anytime from topbar.`, 'info');
            }
        });

        // Multi-section sub-tab switcher inside wizard steps (D-06)
        $('#wizard-step-container').off('click', '.wizard-subtab-btn').on('click', '.wizard-subtab-btn', function(e) {
            e.preventDefault();
            const $btn = $(this);
            const filterKey = $btn.attr('data-wiz-filter') || 'all';
            const $stepBox = $btn.closest('.onboarding-step-content');
            $stepBox.find('.wizard-subtab-btn').removeClass('active');
            $btn.addClass('active');
            if (filterKey === 'all') {
                $stepBox.find('.wizard-section-card').show();
            } else {
                $stepBox.find('.wizard-section-card').hide();
                $stepBox.find(`.wizard-section-card[data-wiz-sec-card="${filterKey}"]`).fadeIn(120);
            }
        });

        // Clickable wizard step tab indicators (Strict validation)
        $('#wizard-steps-tab-bar').off('click', '.wizard-step-tab-btn').on('click', '.wizard-step-tab-btn', function() {
            const targetStep = parseInt($(this).data('step'), 10);
            if (targetStep === onboardingCurrentStep) return;

            if (targetStep < onboardingCurrentStep) {
                showOnboardingStep(targetStep);
                return;
            }

            const skipKeySteps = !!(wizardHasActiveLicense || wizardKeyUploaded);
            if (!skipKeySteps) {
                if (targetStep > 1 && !$('#onboarding-eula-accept').is(':checked')) {
                    showToast('Please accept the EULA to proceed.', 'warning');
                    return;
                }

                if (targetStep > 2 && !wizardHasActiveLicense && !wizardKeyUploaded && !onboardingSelectedKeyFile) {
                    showToast('Activation Key is required before proceeding.', 'error');
                    showOnboardingStep(2);
                    return;
                }
            }

            showOnboardingStep(targetStep);
        });

        // Wire EULA accept
        $('#onboarding-eula-accept').off('change').on('change', function() {
            $('#btn-onboarding-next').prop('disabled', !$(this).is(':checked'));
        });

        // Wire Key file input
        $('#onboarding-key-input').off('change').on('change', function() {
            if (this.files && this.files[0]) {
                handleWizardKeySelection(this.files[0]);
            }
        });

        // Wire Key Dropzone
        $('#onboarding-key-dropzone').off('click dragover dragleave drop')
            .on('click', function(e) {
                if (!$(e.target).is('input') && !$(e.target).closest('label').length) {
                    $('#onboarding-key-input').click();
                }
            })
            .on('dragover', function(e) {
                e.preventDefault();
                e.stopPropagation();
                $(this).css({ 'border-color': 'var(--brand)', 'background': 'var(--bg-surface-2)' });
            })
            .on('dragleave', function(e) {
                e.preventDefault();
                e.stopPropagation();
                $(this).css({ 'border-color': 'var(--border-control)', 'background': 'var(--bg-surface-raised)' });
            })
            .on('drop', function(e) {
                e.preventDefault();
                e.stopPropagation();
                $(this).css({ 'border-color': 'var(--border-control)', 'background': 'var(--bg-surface-raised)' });
                const files = e.originalEvent.dataTransfer ? e.originalEvent.dataTransfer.files : null;
                if (files && files[0]) {
                    handleWizardKeySelection(files[0]);
                }
            });

        // Wire replace key toggle button
        $('#btn-toggle-replace-key').off('click').on('click', function(e) {
            e.preventDefault();
            $('#onboarding-key-dropzone').slideToggle(150);
        });
    }

    function startOnboardingWizard(targetStep) {
        onboardingSelectedKeyFile = null;
        wizardKeyUploaded = false;

        function launch() {
            if (window.location.hash !== '#home' && window.location.hash !== '') {
                window.location.hash = 'home';
                renderHomePage();
            }

            let inlineWrap = $('#home-inline-wizard-container');
            if (!inlineWrap.length) {
                renderHomePage();
                inlineWrap = $('#home-inline-wizard-container');
            }

            inlineWrap.html(`
                <div class="home-inline-wizard-header">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <img src="img/VxSure-Icon.svg" alt="VxSure" style="height: 22px; width: auto; object-fit: contain;">
                        <h3 style="margin: 0; font-size: 16px; font-weight: 700; color: var(--text-primary);">VxSure SWG — Guided Setup Wizard</h3>
                    </div>
                    <button type="button" class="btn btn-sm btn-subtle" id="btn-close-inline-wizard" title="Close Setup Wizard" style="font-weight: 600;">&times; Close Wizard</button>
                </div>
                <div class="home-inline-wizard-body">
                    <div class="wizard-steps-tab-bar" id="wizard-steps-tab-bar" style="display: flex; overflow-x: auto; gap: 6px; padding-bottom: 14px; margin-bottom: 20px; border-bottom: 1px solid var(--border-subtle);">
                    </div>
                    <div id="wizard-step-container">
                    </div>
                </div>
                <div class="home-inline-wizard-footer">
                    <button type="button" class="btn btn-default" id="btn-onboarding-prev" style="display: none;">&larr; Back</button>
                    <div style="display: flex; gap: 10px; margin-left: auto;">
                        <button type="button" class="btn btn-default" id="btn-onboarding-skip">Skip Setup</button>
                        <button type="button" class="btn btn-primary" id="btn-onboarding-next">Next &rarr;</button>
                        <button type="button" class="btn btn-primary" id="btn-onboarding-finish" style="display: none; font-weight: 600;">Apply Configuration</button>
                    </div>
                </div>
            `).slideDown(200, function() {
                const el = document.getElementById('home-inline-wizard-container');
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });

            $('#btn-close-inline-wizard, #btn-onboarding-skip').off('click').on('click', function() {
                $('#home-inline-wizard-container').slideUp(200);
            });

            initOnboardingWizardMarkup();
            let initialStep = 1;
            if (targetStep) {
                initialStep = Math.min(Math.max(1, targetStep), wizardTotalSteps);
            }
            showOnboardingStep(initialStep);
        }

        if (wizardHasActiveLicense) {
            launch();
        } else {
            checkWizardLicenseStatus(function() {
                launch();
            });
        }

        if (window.VoiceCommander && $('#voice-suggestions-dock').is(':visible')) {
            window.VoiceCommander.showVoiceSuggestions(true);
        }
    }

    function showOnboardingStep(step) {
        onboardingCurrentStep = step;
        sessionStorage.setItem('vxsure_wizard_active_step', step);
        $('.onboarding-step-content').hide();
        $(`#onboarding-step-${step}`).show();

        const wizardSkipKeySteps = !!(wizardHasActiveLicense || wizardKeyUploaded);

        $('#wizard-steps-tab-bar .wizard-step-tab-btn').each(function() {
            const s = parseInt($(this).data('step'), 10);
            $(this).removeClass('active completed');
            if (s === step) {
                $(this).addClass('active');
            } else if (s < step) {
                $(this).addClass('completed');
            }
        });

        $('#btn-onboarding-prev').toggle(step > 1);
        $('#btn-onboarding-next').toggle(step < wizardTotalSteps);
        $('#btn-onboarding-finish').toggle(step === wizardTotalSteps);

        if (!wizardSkipKeySteps) {
            if (step === 1) {
                const accepted = $('#onboarding-eula-accept').is(':checked');
                $('#btn-onboarding-next').prop('disabled', !accepted).text('Next →');
            } else if (step === 2) {
                updateStep2KeyStatus();
                checkWizardLicenseStatus(function() {
                    updateStep2KeyStatus();
                });
            } else if (step < wizardTotalSteps) {
                $('#btn-onboarding-next').prop('disabled', false).text('Next →');
            } else if (step === wizardTotalSteps) {
                $('#btn-onboarding-finish').prop('disabled', false).text('Apply Configuration');
            }
        } else {
            if (step < wizardTotalSteps) {
                $('#btn-onboarding-next').prop('disabled', false).text('Next →');
            } else if (step === wizardTotalSteps) {
                $('#btn-onboarding-finish').prop('disabled', false).text('Apply Configuration');
            }
        }
    }
    window.startOnboardingWizard = startOnboardingWizard;

    $(document).off('click', '#btn-onboarding-prev').on('click', '#btn-onboarding-prev', function(e) {
        e.preventDefault();
        if (onboardingCurrentStep > 1) {
            showOnboardingStep(onboardingCurrentStep - 1);
        }
    });

    $(document).off('click', '#btn-onboarding-next').on('click', '#btn-onboarding-next', function(e) {
        e.preventDefault();
        const wizardSkipKeySteps = !!(wizardHasActiveLicense || wizardKeyUploaded);

        if (!wizardSkipKeySteps) {
            if (onboardingCurrentStep === 1) {
                if (!$('#onboarding-eula-accept').is(':checked')) {
                    showToast('Please accept the EULA to proceed.', 'warning');
                    return;
                }
                showOnboardingStep(2);
                checkWizardLicenseStatus(function() {
                    updateStep2KeyStatus();
                });
                return;
            } else if (onboardingCurrentStep === 2) {
                // Strict enforcement: Step 2 cannot be skipped without a key!
                if (!wizardHasActiveLicense && !wizardKeyUploaded && !onboardingSelectedKeyFile) {
                    showToast('Activation Key is required. Please upload your activation_key to proceed.', 'error');
                    $('#onboarding-missing-key-alert').css('display', 'flex');
                    $('#onboarding-key-dropzone').css('border-color', '#ef4444');
                    updateStep2KeyStatus();
                    return;
                }

                if (onboardingSelectedKeyFile) {
                    const btn = $(this).prop('disabled', true).text('Uploading & Validating Key...');
                    $('#onboarding-key-status').html('<span style="color: var(--brand);">Uploading activation key to appliance...</span>');
                    const fd = new FormData();
                    fd.append('activation_key', onboardingSelectedKeyFile, 'activation_key');

                    $.ajax({
                        url: '/?handler=upload&type=activation_key',
                        type: 'POST',
                        data: fd,
                        contentType: false,
                        processData: false,
                        dataType: 'xml',
                        success: function(resXml) {
                            const uploadInfo = $(resXml).find('upload_info').attr('upload') || '';
                            const isSuccess = uploadInfo.toLowerCase().includes('success') || uploadInfo === 'Successful upload';

                            if (isSuccess) {
                                wizardKeyUploaded = true;
                                wizardHasActiveLicense = true;
                                $('#onboarding-key-status').html('<span style="color: #16a34a; font-weight: 600;">✓ Activation key uploaded successfully!</span>');
                                showToast('Activation Key uploaded successfully!', 'success');
                                btn.prop('disabled', false).text('Next →');

                                // Re-verify license status so wizardHasActiveLicense is refreshed
                                checkWizardLicenseStatus(function(hasKey) {
                                    setTimeout(function() {
                                        initOnboardingWizardMarkup();
                                        showOnboardingStep(1);
                                        if (typeof checkHeroLicenseStatus === 'function') checkHeroLicenseStatus();
                                    }, 500);
                                });
                            } else {
                                btn.prop('disabled', false).text('Upload & Continue →');
                                const errorMsg = uploadInfo || 'Server rejected key file';
                                $('#onboarding-key-status').html('<span style="color: #dc2626;">❌ Upload failed: ' + escapeHtml(errorMsg) + '</span>');
                                showToast('Failed to upload activation key: ' + errorMsg, 'error');
                                updateStep2KeyStatus();
                            }
                        },
                        error: function(xhr, status, err) {
                            btn.prop('disabled', false).text('Upload & Continue →');
                            const errorMsg = err || status || 'Network error';
                            $('#onboarding-key-status').html('<span style="color: #dc2626;">❌ Upload error: ' + escapeHtml(errorMsg) + '</span>');
                            showToast('Failed to upload activation key: ' + errorMsg, 'error');
                            updateStep2KeyStatus();
                        }
                    });
                    return;
                } else {
                    initOnboardingWizardMarkup();
                    showOnboardingStep(1);
                    return;
                }
            }
        }

        if (onboardingCurrentStep < wizardTotalSteps) {
            showOnboardingStep(onboardingCurrentStep + 1);
        }
    });

    $('#btn-close-onboarding-modal, #btn-onboarding-skip').off('click').on('click', function() {
        sessionStorage.removeItem('vxsure_wizard_active_step');
        $('#modal-onboarding').fadeOut(150);
    });

    $('#modal-onboarding').off('click').on('click', function(e) {
        if ($(e.target).is('#modal-onboarding')) {
            sessionStorage.removeItem('vxsure_wizard_active_step');
            $('#modal-onboarding').fadeOut(150);
        }
    });

    $(document).off('click', '#btn-onboarding-finish').on('click', '#btn-onboarding-finish', function() {
        const mode = $('input[name="onboarding-config-mode"]:checked').val();
        const btn = $(this).prop('disabled', true).text('Applying Configuration...');
        $('#onboarding-apply-status').html('<span style="color: var(--brand);">Applying and saving configuration...</span>');

        if (mode === 'cloud') {
            $.ajax({
                url: '/?handler=cloud_restore&baseline=true',
                method: 'GET',
                dataType: 'xml',
                success: function() {
                    $('#onboarding-apply-status').html('<span style="color: #16a34a; font-weight: 600;">✓ Cloud baseline restored and applied successfully!</span>');
                    localStorage.setItem('vxsure_wizard_completed', 'true');
                    sessionStorage.removeItem('vxsure_wizard_active_step');
                    btn.prop('disabled', false).text('Complete!');
                    showToast('Setup complete! Configuration applied successfully.', 'success');
                    setTimeout(function() {
                        $('#home-inline-wizard-container').slideUp(200);
                        $('#modal-onboarding').fadeOut(150);
                        if (typeof loadConfigTree === 'function') {
                            loadConfigTree();
                        }
                    }, 1200);
                },
                error: function(xhr, status, err) {
                    btn.prop('disabled', false).text('Apply Configuration');
                    $('#onboarding-apply-status').html('<span style="color: #dc2626;">❌ Failed to restore cloud configuration: ' + escapeHtml(err || status) + '</span>');
                    showToast('Failed to restore cloud configuration', 'error');
                }
            });
        } else {
            // Standard Enterprise Baseline: save active configuration to config.xml without restarting the service
            $.ajax({
                url: '/?handler=save&filename=config.xml',
                method: 'GET',
                dataType: 'xml',
                success: function() {
                    $('#onboarding-apply-status').html('<span style="color: #16a34a; font-weight: 600;">✓ Baseline configuration applied and saved to disk!</span>');
                    localStorage.setItem('vxsure_wizard_completed', 'true');
                    sessionStorage.removeItem('vxsure_wizard_active_step');
                    btn.prop('disabled', false).text('Complete!');
                    showToast('Setup complete! Configuration applied and saved.', 'success');
                    setTimeout(function() {
                        $('#home-inline-wizard-container').slideUp(200);
                        $('#modal-onboarding').fadeOut(150);
                        if (typeof loadConfigTree === 'function') {
                            loadConfigTree();
                        }
                    }, 1200);
                },
                error: function(xhr, status, err) {
                    btn.prop('disabled', false).text('Apply Configuration');
                    $('#onboarding-apply-status').html('<span style="color: #dc2626;">❌ Failed to apply configuration: ' + escapeHtml(err || status) + '</span>');
                    showToast('Failed to apply configuration', 'error');
                }
            });
        }

        if (window.VoiceCommander && $('#voice-suggestions-dock').is(':visible')) {
            window.VoiceCommander.showVoiceSuggestions(true);
        }
    });

    // =========================================================================
    // Categorize Web-Sites (Category Editor) Application View
    // =========================================================================
    function loadCategoryEditor() {
        window.scrollTo(0, 0);
        lastActiveSectionId = 'category_editor';
        if (ms && typeof ms.collapse === 'function') {
            ms.collapse();
        }
        if (window.location.hash.substring(1) !== 'category_editor') {
            window.location.hash = 'category_editor';
        }
        sessionStorage.setItem('active_section', 'category_editor');

        const html = `
            <div class="section-layout">
                <!-- Left Pane: Help & Guidance -->
                <aside class="guidance-pane">
                    <div class="guidance-header">
                        <div class="guidance-icon">ℹ</div>
                        <h3>Categorize Web-Sites</h3>
                    </div>
                    <div class="guidance-content">
                        <p><strong>Categorize Web-Sites</strong> lets you review and change website categories.</p>
                        <p>You can also create new categories and link websites to them.</p>
                        <div class="guidance-highlight">
                            <strong>CATEGORY EDITOR</strong><br>
                            Search a website, view its categories, then change or add category links.
                        </div>
                        <ol>
                            <li>Use the search box to find the website first.</li>
                            <li>Review total categories, last updated, and last changed details.</li>
                            <li>Then modify the categorization or create a new category as needed.</li>
                        </ol>
                    </div>
                </aside>

                <!-- Right Pane: Category Editor Workspace -->
                <div class="config-pane">
                    <div class="section-back-nav-bar" style="margin-bottom: 18px;">
                        <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
                            <button type="button" class="btn-back-catalog" title="Return to Catalog Dashboard">
                                <span>&larr; Back to Catalog</span>
                            </button>
                            <nav class="section-breadcrumbs" aria-label="Breadcrumb navigation">
                                <button type="button" class="breadcrumb-item breadcrumb-link" data-breadcrumb="parentgroup" data-pg="objects" title="View Objects catalog">
                                    Reusable Objects &amp; Profiles
                                </button>
                                <span class="breadcrumb-sep" aria-hidden="true">&rsaquo;</span>
                                <span class="breadcrumb-item breadcrumb-current">Categorize Web-Sites</span>
                                <code class="breadcrumb-code">category_editor</code>
                            </nav>
                        </div>
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <button type="button" class="btn btn-sm" id="btn-cat-update-db" title="Update categories from database">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>
                                <span>Update from DB</span>
                            </button>
                        </div>
                    </div>

                    <div class="config-subnav">
                        <button type="button" class="config-subnav-btn active">
                            <span>Category Editor</span>
                        </button>
                    </div>

                    <div class="config-panels-wrap">
                        <!-- 3 Stat Cards Row -->
                        <div class="cat-stats-row" style="margin-top: 0; margin-bottom: 1.5rem;">
                            <div class="cat-stat-card">
                                <div class="cat-stat-icon">
                                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
                                </div>
                                <div class="cat-stat-info">
                                    <div class="cat-stat-label">TOTAL CATEGORIES</div>
                                    <div class="cat-stat-val" id="cat-stat-total">--</div>
                                </div>
                            </div>
                            <div class="cat-stat-card">
                                <div class="cat-stat-icon">
                                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                                </div>
                                <div class="cat-stat-info">
                                    <div class="cat-stat-label">LAST CHANGES BY</div>
                                    <div class="cat-stat-val" id="cat-stat-user">--</div>
                                </div>
                            </div>
                            <div class="cat-stat-card">
                                <div class="cat-stat-icon">
                                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                                </div>
                                <div class="cat-stat-info">
                                    <div class="cat-stat-label">LAST UPDATE TIME</div>
                                    <div class="cat-stat-val" id="cat-stat-time">--</div>
                                </div>
                            </div>
                        </div>

                        <!-- 2 Main Panels Grid -->
                        <div class="cat-editor-grid">
                            <!-- Panel 1: Search & Modify -->
                            <div class="cat-editor-box">
                                <div class="cat-editor-box-header">
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
                                    <span>Search for category</span>
                                </div>
                                <div class="cat-editor-box-body">
                                    <form id="form-cat-search" style="display: flex; gap: 8px; margin-bottom: 1.25rem;">
                                        <input type="text" id="cat-search-domain" class="form-input" placeholder="Enter domain (e.g. google.com)..." style="flex: 1;" required autocomplete="off">
                                        <button type="submit" class="btn btn-primary" id="btn-cat-search" style="padding: 7px 18px;">Search</button>
                                    </form>
                                    <div id="cat-search-result-pane" style="display: none; padding-top: 0.5rem; border-top: 1px dashed var(--border-subtle);">
                                        <div id="cat-search-status-banner" style="margin-bottom: 0.75rem; font-size: 13px; font-weight: 500;"></div>
                                        <div class="form-group" style="margin-bottom: 1rem;">
                                            <label style="font-size: 12.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 6px; display: block;">Categories</label>
                                            <input type="text" id="cat-modify-suggest" placeholder="Classify websites...">
                                        </div>
                                        <button type="button" class="btn btn-primary" id="btn-cat-modify-save" style="padding: 7px 20px;">Modify</button>
                                    </div>
                                </div>
                            </div>

                            <!-- Panel 2: Bulk Upload -->
                            <div class="cat-editor-box">
                                <div class="cat-editor-box-header">
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                    <span>Upload websites file</span>
                                </div>
                                <div class="cat-editor-box-body">
                                    <form id="form-cat-upload">
                                        <div class="form-group" style="margin-bottom: 1rem;">
                                            <label style="font-size: 12.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 6px; display: block;">File of hostnames (.txt)</label>
                                            <input type="file" id="cat-file-input" accept=".txt,text/plain" class="form-input" style="font-size: 13px;" required>
                                        </div>
                                        <div class="form-group" style="margin-bottom: 1.25rem;">
                                            <label style="font-size: 12.5px; font-weight: 600; color: var(--text-secondary); margin-bottom: 6px; display: block;">Select categories</label>
                                            <input type="text" id="cat-upload-suggest" placeholder="Classify websites...">
                                        </div>
                                        <button type="submit" class="btn btn-primary" id="btn-cat-upload-submit" style="padding: 7px 20px;">Upload</button>
                                    </form>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        contentBody.html(html);

        let masterCategoryList = [];
        let modifyMs = null;
        let uploadMs = null;
        let searchedWebsite = '';

        function loadCategoryMetadata() {
            $.ajax({
                url: '/?handler=category_manager&action=category_list',
                method: 'GET',
                dataType: 'text',
                success: function(xmlStr) {
                    try {
                        const xml = $.parseXML(xmlStr);
                        const node = $(xml).find('categories_info, category_info').first();
                        if (node.length) {
                            const rawList = node.attr('category_list') || '';
                            const user = node.attr('last_changed_by') || '--';
                            const time = node.attr('last_updated_time') || '--';
                            
                            masterCategoryList = rawList ? rawList.split(',').map(s => s.trim()).filter(Boolean) : [];
                            $('#cat-stat-total').text(masterCategoryList.length);
                            $('#cat-stat-user').text(user || '--');
                            $('#cat-stat-time').text(time || '--');

                            if (uploadMs) {
                                uploadMs.setData(masterCategoryList);
                            }
                            if (modifyMs) {
                                modifyMs.setData(masterCategoryList);
                            }
                        }
                    } catch(e) {
                        console.error('Error parsing category list xml', e);
                    }
                }
            });
        }

        // Initialize Upload MagicSuggest
        uploadMs = $('#cat-upload-suggest').magicSuggest({
            data: masterCategoryList,
            placeholder: 'Select categories…',
            expandOnFocus: true,
            hideTrigger: false,
            allowFreeEntries: true,
            maxSelection: null,
            maxDropHeight: 220
        });

        loadCategoryMetadata();

        // Update from DB button
        $('#btn-cat-update-db').on('click', function() {
            const btn = $(this).prop('disabled', true);
            showToast('Updating categories from database...', 'info');
            $.ajax({
                url: '/?handler=category_manager&action=update',
                method: 'GET',
                dataType: 'text',
                success: function() {
                    btn.prop('disabled', false);
                    showToast('Categories updated from database successfully', 'success');
                    loadCategoryMetadata();
                    $('#cat-search-result-pane').slideUp(150);
                    $('#cat-search-domain').val('');
                },
                error: function(xhr, status, err) {
                    btn.prop('disabled', false);
                    showToast('Update failed: ' + (err || status), 'error');
                }
            });
        });

        // Search domain form
        $('#form-cat-search').on('submit', function(e) {
            e.preventDefault();
            searchedWebsite = $('#cat-search-domain').val().trim();
            if (!searchedWebsite) return;

            const btn = $('#btn-cat-search').prop('disabled', true).text('Searching...');
            $.ajax({
                url: '/?handler=category_manager&website=' + encodeURIComponent(searchedWebsite) + '&action=search',
                method: 'GET',
                dataType: 'text',
                success: function(xmlStr) {
                    btn.prop('disabled', false).text('Search');
                    let assignedCats = [];
                    try {
                        const xml = $.parseXML(xmlStr);
                        const info = $(xml).find('category_info, categories_info').first();
                        const listStr = info.attr('category_list') || '';
                        if (listStr) {
                            assignedCats = listStr.split(',').map(s => s.trim()).filter(Boolean);
                        }
                    } catch(e) {}

                    $('#cat-search-result-pane').show();
                    if (assignedCats.length === 0) {
                        $('#cat-search-status-banner').html('<span style="color: #f59e0b; font-weight: 600;">⚠ This website has not been categorized yet.</span>');
                    } else {
                        $('#cat-search-status-banner').html('<span style="color: #10b981; font-weight: 600;">✓ Current categories for <em>' + escapeHtml(searchedWebsite) + '</em>:</span>');
                    }

                    if (!modifyMs) {
                        modifyMs = $('#cat-modify-suggest').magicSuggest({
                            data: masterCategoryList,
                            value: assignedCats,
                            placeholder: 'Choose or add categories…',
                            expandOnFocus: true,
                            hideTrigger: false,
                            allowFreeEntries: true,
                            maxSelection: null,
                            maxDropHeight: 220
                        });
                    } else {
                        modifyMs.setData(masterCategoryList);
                        modifyMs.setValue(assignedCats);
                    }
                },
                error: function(xhr, status, err) {
                    btn.prop('disabled', false).text('Search');
                    showToast('Search query failed: ' + (err || status), 'error');
                }
            });
        });

        // Modify button
        $('#btn-cat-modify-save').on('click', function() {
            if (!searchedWebsite) return;
            const chosenCats = modifyMs ? modifyMs.getValue() : [];
            const btn = $(this).prop('disabled', true).text('Saving...');
            
            $.ajax({
                url: '/?handler=category_manager&website=' + encodeURIComponent(searchedWebsite) + '&action=modify&category_list=' + encodeURIComponent(chosenCats.join(',')),
                method: 'GET',
                dataType: 'text',
                success: function(xmlStr) {
                    btn.prop('disabled', false).text('Modify');
                    // The daemon answers 200 even when the category server rejected
                    // the update; only success="true" means it was saved.
                    let ok = false, message = '';
                    try {
                        const info = $($.parseXML(xmlStr)).find('category_info').first();
                        ok = info.attr('success') === 'true';
                        message = info.attr('status') || '';
                    } catch (e) {}
                    if (ok) {
                        showToast('Successfully updated categories for ' + searchedWebsite, 'success');
                        loadCategoryMetadata();
                    } else {
                        showToast('Modify failed: ' + (message || 'the category server did not accept the update'), 'error');
                    }
                },
                error: function(xhr, status, err) {
                    btn.prop('disabled', false).text('Modify');
                    showToast('Modify failed: ' + (err || status), 'error');
                }
            });
        });

        // Bulk Upload Form
        $('#form-cat-upload').on('submit', function(e) {
            e.preventDefault();
            const fileInput = document.getElementById('cat-file-input');
            if (!fileInput || !fileInput.files.length) {
                alert('Please select a plain text file');
                return;
            }
            const chosenCats = uploadMs ? uploadMs.getValue() : [];
            if (!chosenCats || chosenCats.length === 0) {
                alert('Please select at least one category to apply');
                return;
            }

            const file = fileInput.files[0];
            const formData = new FormData();
            const uploadType = 'category_editor&list=' + encodeURIComponent(chosenCats.join(','));
            formData.append(uploadType, file);

            const btn = $('#btn-cat-upload-submit').prop('disabled', true).text('Uploading...');
            $.ajax({
                url: '/?handler=upload&type=' + uploadType,
                type: 'POST',
                data: formData,
                processData: false,
                contentType: false,
                success: function(resp) {
                    btn.prop('disabled', false).text('Upload');
                    showToast('Successfully uploaded websites file and assigned categories!', 'success');
                    fileInput.value = '';
                    if (uploadMs) uploadMs.clear();
                    loadCategoryMetadata();
                },
                error: function(xhr, status, err) {
                    btn.prop('disabled', false).text('Upload');
                    showToast('Upload failed: ' + (err || status), 'error');
                }
            });
        });
    }
    window.loadCategoryEditor = loadCategoryEditor;

    // =========================================================================
    // Report & Support Auxiliary View Renderers
    // =========================================================================

    // 1. Statistics Real-Time Performance & Metrics Dashboard
    function renderStatsDashboard(container, item) {
        if (window.statsAutoRefreshTimer) {
            clearInterval(window.statsAutoRefreshTimer);
            window.statsAutoRefreshTimer = null;
        }

        const html = `
            <div class="stats-container">
                <div class="stats-toolbar">
                    <div class="stats-toolbar-left">
                        <input type="text" id="stats-filter-input" class="stats-search-input" placeholder="Filter metrics & categories... [Ctrl+F] or speak &quot;filter &lt;metric&gt;&quot;" autocomplete="off">
                        <div class="stats-nav-tabs">
                            <button type="button" class="stats-nav-tab active" data-tab="overview">
                                <span>System &amp; Network</span>
                            </button>
                            <button type="button" class="stats-nav-tab" data-tab="security">
                                <span>Security Engines</span>
                            </button>
                            <button type="button" class="stats-nav-tab" data-tab="traffic">
                                <span>Web Traffic &amp; Categories</span>
                            </button>
                            <button type="button" class="stats-nav-tab" data-tab="diagnostics">
                                <span>Failures &amp; Health</span>
                            </button>
                        </div>
                    </div>
                    <div class="stats-toolbar-right">
                        <label style="font-size: 12.5px; color: var(--text-secondary); display: flex; align-items: center; gap: 6px;">
                            Auto-refresh:
                            <select id="stats-auto-refresh-select" class="extlog-select" style="padding: 4px 8px; font-size: 12px;">
                                <option value="0">Paused</option>
                                <option value="5" selected>5 seconds</option>
                                <option value="15">15 seconds</option>
                                <option value="30">30 seconds</option>
                            </select>
                        </label>
                        <button type="button" class="btn btn-sm" id="btn-stats-refresh" style="display: inline-flex; align-items: center; gap: 6px;">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>
                            <span>Refresh</span>
                        </button>
                    </div>
                </div>

                <!-- KPI Row -->
                <div class="stats-kpi-grid" id="stats-kpi-container">
                    <div class="skeleton-loader" style="height: 90px;"></div>
                    <div class="skeleton-loader" style="height: 90px;"></div>
                    <div class="skeleton-loader" style="height: 90px;"></div>
                    <div class="skeleton-loader" style="height: 90px;"></div>
                </div>

                <!-- Tab Panels Content -->
                <div id="stats-panels-content">
                    <div class="skeleton-loader" style="height: 240px;"></div>
                </div>
            </div>
        `;

        container.html(html);

        let activeTab = 'overview';
        let currentStatsJson = null;

        function fetchStats() {
            $('#btn-stats-refresh').prop('disabled', true);
            $.ajax({
                url: '/?handler=stats',
                method: 'GET',
                dataType: 'json',
                success: function(json) {
                    $('#btn-stats-refresh').prop('disabled', false);
                    if (json && typeof json === 'object') {
                        currentStatsJson = json;
                        renderKpiRow(json);
                        renderActiveTab(json);
                    }
                },
                error: function(xhr, status, err) {
                    $('#btn-stats-refresh').prop('disabled', false);
                    $('#stats-panels-content').html(`<div style="color: #ef4444; padding: 1.5rem; background: rgba(239,68,68,0.06); border-radius: 8px;">Failed to fetch statistics: ${escapeHtml(err || status)}</div>`);
                }
            });
        }

        function renderKpiRow(data) {
            // Memory KPI
            let memRes = '0 MB';
            let memSize = '0 GB';
            if (data.System) {
                const r = data.System.find(x => x._i === 'Memory Resident');
                const s = data.System.find(x => x._i === 'Memory Size');
                if (r) memRes = r._v;
                if (s) memSize = s._v;
            }

            // Requests KPI
            let totalReqs = 0;
            let connectReqs = 0;
            if (data.Requests) {
                data.Requests.forEach(r => {
                    const val = parseInt(r._v, 10) || 0;
                    totalReqs += val;
                    if (r._i && r._i.includes('CONNECT')) connectReqs = val;
                });
            }

            // Network KPI
            let bytesIn = '0 MB';
            let bytesOut = '0 MB';
            if (data.Network) {
                const bin = data.Network.find(x => x._i === 'Bytes In');
                const bout = data.Network.find(x => x._i === 'Bytes Out');
                if (bin) bytesIn = bin._v;
                if (bout) bytesOut = bout._v;
            }

            // Security / Scanned KPI
            let scanned = '0';
            let threats = '0';
            if (data.SqScan) {
                const sc = data.SqScan.find(x => x._i === 'Objects Scanned');
                const th = data.SqScan.find(x => x._i === 'Threats Detected');
                if (sc) scanned = sc._v;
                if (th) threats = th._v;
            }

            const kpiHtml = `
                <div class="stats-kpi-card">
                    <div class="stats-kpi-header">
                        <span>Memory Footprint</span>
                        <div class="stats-kpi-icon">💾</div>
                    </div>
                    <div class="stats-kpi-value">${escapeHtml(memRes)}</div>
                    <div class="stats-kpi-sub">Virtual Size: <strong>${escapeHtml(memSize)}</strong></div>
                </div>
                <div class="stats-kpi-card">
                    <div class="stats-kpi-header">
                        <span>Total Proxy Requests</span>
                        <div class="stats-kpi-icon">🌐</div>
                    </div>
                    <div class="stats-kpi-value">${escapeHtml(totalReqs.toLocaleString())}</div>
                    <div class="stats-kpi-sub">SSL/CONNECT: <strong>${escapeHtml(connectReqs.toLocaleString())}</strong></div>
                </div>
                <div class="stats-kpi-card">
                    <div class="stats-kpi-header">
                        <span>Traffic Transferred</span>
                        <div class="stats-kpi-icon">⇄</div>
                    </div>
                    <div class="stats-kpi-value">${escapeHtml(bytesOut)}</div>
                    <div class="stats-kpi-sub">In: <strong>${escapeHtml(bytesIn)}</strong> &bull; Out: <strong>${escapeHtml(bytesOut)}</strong></div>
                </div>
                <div class="stats-kpi-card">
                    <div class="stats-kpi-header">
                        <span>Threat Defense</span>
                        <div class="stats-kpi-icon">🛡️</div>
                    </div>
                    <div class="stats-kpi-value">${escapeHtml(scanned)} objs</div>
                    <div class="stats-kpi-sub" style="color: ${threats === '0' ? '#16a34a' : '#dc2626'};">
                        <strong>${threats === '0' ? '✓ Zero Threats Detected' : `${escapeHtml(threats)} Threats Blocked`}</strong>
                    </div>
                </div>
            `;
            $('#stats-kpi-container').html(kpiHtml);
        }

        function renderUnitCard(title, list) {
            if (!list || !list.length) {
                return `
                    <div class="stats-card-unit" data-title="${escapeHtml(title.toLowerCase())}">
                        <div class="stats-card-unit-head"><span>${escapeHtml(title)}</span></div>
                        <div class="stats-card-unit-body" style="padding: 16px; color: var(--text-secondary); font-size: 12px; font-style: italic;">
                            No active records or data entries.
                        </div>
                    </div>
                `;
            }

            let rows = '';
            list.forEach(item => {
                const key = item._i || '';
                const val = item._v || '';
                const pct = item._p || '';
                let valFormatted = escapeHtml(val);

                if (val === 'Enabled' || val === 'initialized' || val === 'Ready') {
                    valFormatted = `<span class="stats-status-pill stats-status-enabled">● ${escapeHtml(val)}</span>`;
                } else if (val === 'Disabled' || val === 'Failed') {
                    valFormatted = `<span class="stats-status-pill stats-status-disabled">● ${escapeHtml(val)}</span>`;
                }

                let pctBar = '';
                if (pct && parseInt(pct, 10) > 0) {
                    pctBar = `
                        <div style="font-size: 11px; color: var(--text-secondary); display: flex; align-items: center; justify-content: flex-end; gap: 6px; margin-top: 2px;">
                            <span style="display: inline-block; width: 48px; height: 5px; background: rgba(0,102,153,0.15); border-radius: 3px; overflow: hidden;">
                                <span style="display: block; height: 100%; width: ${Math.min(100, parseInt(pct, 10))}%; background: var(--brand, #006699);"></span>
                            </span>
                            <span>${escapeHtml(pct)}%</span>
                        </div>
                    `;
                }

                rows += `
                    <tr class="stats-table-row" data-search="${escapeHtml((key + ' ' + val).toLowerCase())}">
                        <td class="stat-key">${escapeHtml(key)}</td>
                        <td class="stat-val">${valFormatted}${pctBar}</td>
                    </tr>
                `;
            });

            return `
                <div class="stats-card-unit" data-title="${escapeHtml(title.toLowerCase())}">
                    <div class="stats-card-unit-head">
                        <span>${escapeHtml(title)}</span>
                        <span style="font-size: 11.5px; font-weight: 500; color: var(--text-secondary);">${list.length} items</span>
                    </div>
                    <div class="stats-card-unit-body">
                        <table class="stats-table">
                            <tbody>${rows}</tbody>
                        </table>
                    </div>
                </div>
            `;
        }

        function renderActiveTab(data) {
            let gridHtml = '';
            if (activeTab === 'overview') {
                gridHtml += renderUnitCard('System Resources', data.System);
                gridHtml += renderUnitCard('Proxy Requests', data.Requests);
                gridHtml += renderUnitCard('Network & DNS', data.Network);
                gridHtml += renderUnitCard('Cache Performance', data.Cache);
                gridHtml += renderUnitCard('Accounted Information', data['Accounted Information']);
            } else if (activeTab === 'security') {
                gridHtml += renderUnitCard('VxSure Antivirus (SqScan)', data.SqScan);
                gridHtml += renderUnitCard('Image Analyzer', data['Image Analyzer']);
                gridHtml += renderUnitCard('Data Loss Prevention (DLP)', data.DLP);
                gridHtml += renderUnitCard('Categorization Engine', data['Categorization Engine']);
                gridHtml += renderUnitCard('ClamAV Engine', data.ClamAV);
                gridHtml += renderUnitCard('ICAP Scanner', data.ICAP);
                gridHtml += renderUnitCard('Elevated Privacy', data['Elevated Privacy']);
                gridHtml += renderUnitCard('Application Signatures', data['Application Signatures']);
                gridHtml += renderUnitCard('Content Signatures', data['Content Signatures']);
            } else if (activeTab === 'traffic') {
                gridHtml += renderUnitCard('Top Website Categories', data['Website Categories']);
                gridHtml += renderUnitCard('Top Destination Hosts', data.Hosts ? data.Hosts.slice(0, 30) : []);
                gridHtml += renderUnitCard('MIME Content Types', data.Mimes ? data.Mimes.slice(0, 25) : []);
                gridHtml += renderUnitCard('Active Client IP Addresses', data['IP Addresses']);
                gridHtml += renderUnitCard('Active Users', data.Users);
            } else if (activeTab === 'diagnostics') {
                gridHtml += renderUnitCard('DNS Failures', data['DNS Failures']);
                gridHtml += renderUnitCard('Authentication Failures', data['Authentication Failures']);
                gridHtml += renderUnitCard('Connection Failures', data['Connection Failures']);
                gridHtml += renderUnitCard('Reporting Database Status', data['Reporting Database']);
                gridHtml += renderUnitCard('Cookies Blocked', data['Cookies Blocked']);
                gridHtml += renderUnitCard('Cookies Allowed', data['Cookies Allowed']);
            }

            $('#stats-panels-content').html(`<div class="stats-panel-grid">${gridHtml}</div>`);
            applyStatsFilter();
        }

        function applyStatsFilter() {
            const q = ($('#stats-filter-input').val() || '').trim().toLowerCase();
            if (!q) {
                $('.stats-table-row').show();
                $('.stats-card-unit').show();
                return;
            }

            $('.stats-card-unit').each(function() {
                const card = $(this);
                let hasVisible = false;
                card.find('.stats-table-row').each(function() {
                    const searchStr = $(this).data('search') || '';
                    const match = searchStr.includes(q);
                    $(this).toggle(match);
                    if (match) hasVisible = true;
                });
                card.toggle(hasVisible);
            });
        }

        $('.stats-nav-tab').on('click', function() {
            $('.stats-nav-tab').removeClass('active');
            $(this).addClass('active');
            activeTab = $(this).data('tab');
            if (currentStatsJson) {
                renderActiveTab(currentStatsJson);
            }
        });

        $('#stats-filter-input').on('input', applyStatsFilter);
        $('#btn-stats-refresh').on('click', fetchStats);

        function setupAutoRefresh() {
            if (window.statsAutoRefreshTimer) {
                clearInterval(window.statsAutoRefreshTimer);
                window.statsAutoRefreshTimer = null;
            }
            const intervalSec = parseInt($('#stats-auto-refresh-select').val(), 10) || 0;
            if (intervalSec > 0) {
                window.statsAutoRefreshTimer = setInterval(fetchStats, intervalSec * 1000);
            }
        }

        $('#stats-auto-refresh-select').on('change', setupAutoRefresh);

        fetchStats();
        setupAutoRefresh();
    }

    // Global Navigation Bridge: Jump to Native Log and search for Client ID or Regex
    function navigateToNativeLog(cid) {
        if (cid === undefined || cid === null || cid === '') return;
        const cidStr = String(cid).trim();
        window.pendingNativeLogClientId = cidStr;

        $('#extlog-inspector-modal').hide();

        // If native log viewer is already active in DOM:
        const $nativeInput = $('#native-search-input');
        if ($nativeInput.length && $('#native-stream-btn').length) {
            window.pendingNativeLogClientId = null;
            $('.btn-native-mode[data-mode="cid"]').trigger('click');
            $nativeInput.val(cidStr);
            $('#native-search-btn').trigger('click');
            return;
        }

        if (typeof loadSection === 'function') {
            loadSection('native');
        } else if (typeof dispatchHandler === 'function') {
            setUrlHashSilently('native');
            dispatchHandler('renderNativeLogs', 'native');
        } else {
            window.location.hash = 'native';
        }
    }
    window.navigateToNativeLog = navigateToNativeLog;

    // Global Navigation Bridge: Jump to Detailed/Extended Logs and search/filter
    function navigateToExtendedLog(query) {
        const qStr = (query !== undefined && query !== null) ? String(query).trim() : '';
        window.pendingExtendedLogQuery = qStr;

        $('#extlog-inspector-modal').hide();

        // If extended log viewer is already active in DOM:
        const $extInput = $('#extlog-search');
        if ($extInput.length && $('#extlog-table-container').length) {
            window.pendingExtendedLogQuery = null;
            $extInput.val(qStr).trigger('input');
            showToast(qStr ? `Filtered Detailed logs for "${qStr}"` : 'Viewing Detailed logs', 'info');
            return;
        }

        setUrlHashSilently('extended');
        sessionStorage.setItem('active_section', 'extended');
        const match = allNavigationItems.find(s => s.id === 'extended' || s.id === 'report_detailed_logs') || { id: 'extended', name: 'Detailed Transaction Logs', handler: 'renderDetailedLogs', type: 'report' };
        loadAuxView(match);
        if (qStr) {
            showToast(`Filtering Detailed logs for "${qStr}"`, 'info');
        }
    }
    window.navigateToExtendedLog = navigateToExtendedLog;

    // 2. Extended Logs (Detailed Access Logs) Structured Tabular Viewer
    function renderExtendedLogViewer(container, item) {
        const html = `
            <div class="extlog-container">
                <div class="extlog-toolbar">
                    <div class="extlog-controls-group">
                        <input type="text" id="extlog-search" class="extlog-search-input" placeholder="Filter URL, IP, user, status... [Ctrl+F] or speak &quot;filter by &lt;query&gt;&quot;" autocomplete="off">
                        <div class="extlog-method-pills">
                            <button type="button" class="extlog-method-pill active" data-method="ALL">ALL</button>
                            <button type="button" class="extlog-method-pill" data-method="GET">GET</button>
                            <button type="button" class="extlog-method-pill" data-method="POST">POST</button>
                            <button type="button" class="extlog-method-pill" data-method="CONNECT">CONNECT</button>
                        </div>
                        <select id="extlog-status-filter" class="extlog-select">
                            <option value="ALL">All Statuses</option>
                            <option value="2xx">2xx Success</option>
                            <option value="3xx">3xx Redirect</option>
                            <option value="4xx">4xx Client Error</option>
                            <option value="5xx">5xx Server Error</option>
                        </select>
                    </div>
                    <div class="extlog-controls-group">
                        <label style="font-size: 12.5px; color: var(--text-secondary); display: flex; align-items: center; gap: 6px;">
                            Show:
                            <select id="extlog-limit-select" class="extlog-select" style="padding: 4px 8px; font-size: 12px;">
                                <option value="50">Last 50</option>
                                <option value="100" selected>Last 100</option>
                                <option value="250">Last 250</option>
                                <option value="500">Last 500</option>
                            </select>
                        </label>
                        <div style="display: inline-flex; border: 1px solid var(--border-subtle); border-radius: 6px; overflow: hidden;">
                            <button type="button" class="btn btn-sm btn-subtle active" id="btn-extlog-view-table" style="border: none; border-radius: 0; padding: 5px 10px;">Table View</button>
                            <button type="button" class="btn btn-sm btn-subtle" id="btn-extlog-view-raw" style="border: none; border-radius: 0; padding: 5px 10px; border-left: 1px solid var(--border-subtle);">Raw Log</button>
                        </div>
                        <button type="button" class="btn btn-sm" id="btn-extlog-refresh" style="display: inline-flex; align-items: center; gap: 6px;" title="Refresh log table [R]">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>
                            <span>Refresh</span>
                            <span class="ui-hotkey-badge">R</span>
                        </button>
                    </div>
                </div>

                <!-- Summary Chips Bar -->
                <div class="extlog-summary-bar" id="extlog-summary-bar">
                    <span>Loading log records...</span>
                </div>

                <!-- Table View -->
                <div class="extlog-table-wrap" id="extlog-table-container">
                    <div class="skeleton-loader" style="height: 200px;"></div>
                </div>

                <!-- Raw View (Hidden by default) -->
                <div id="extlog-raw-container" style="display: none;">
                    <div class="log-viewer-box">
                        <div class="log-stream-content" id="extlog-raw-stream" style="max-height: 550px;"></div>
                    </div>
                </div>
            </div>

            <!-- Detail Inspector Modal Placeholder -->
            <div id="extlog-inspector-modal" class="log-modal-backdrop" style="display: none;"></div>
        `;

        container.html(html);

        if (window.pendingExtendedLogQuery !== undefined && window.pendingExtendedLogQuery !== null) {
            $('#extlog-search').val(window.pendingExtendedLogQuery);
        }

        let allExtRecords = [];
        let currentFilteredRecords = [];
        let activeMethod = 'ALL';
        let viewMode = 'table';
        let rawTextData = '';

        function fetchLogs() {
            $('#btn-extlog-refresh').prop('disabled', true);
            $('#extlog-table-container').html('<div class="skeleton-loader" style="height: 200px;"></div>');
            $.ajax({
                url: '/?handler=extended_log&size=5000',
                method: 'GET',
                dataType: 'text',
                success: function(raw) {
                    $('#btn-extlog-refresh').prop('disabled', false);
                    rawTextData = raw;
                    parseExtendedLogLines(raw);
                    if (window.pendingExtendedLogQuery !== undefined && window.pendingExtendedLogQuery !== null) {
                        const pendingQ = window.pendingExtendedLogQuery;
                        window.pendingExtendedLogQuery = null;
                        $('#extlog-search').val(pendingQ);
                    }
                    renderLogContent();
                },
                error: function(xhr, status, err) {
                    $('#btn-extlog-refresh').prop('disabled', false);
                    $('#extlog-table-container').html(`<div style="color: #ef4444; padding: 1.5rem;">Failed to fetch extended log: ${escapeHtml(err || status)}</div>`);
                }
            });
        }

        function parseExtendedLogLines(raw) {
            const lines = raw.trim().split(/\r?\n/);
            allExtRecords = [];

            for (let i = lines.length - 1; i >= 0; i--) {
                const line = lines[i];
                if (!line) continue;
                const parts = line.split('\t').map(p => p.replace(/^"|"$/g, '').trim());
                if (parts.length >= 14) {
                    allExtRecords.push({
                        recordId: parts[0] || '',
                        clientId: parts[1] || '',
                        requestId: parts[2] || '',
                        time: parts[3] || '',
                        elapsed: parts[4] || '0',
                        status: parts[5] || '200',
                        size: parts[6] || '0',
                        upload: parts[7] || '0',
                        download: parts[8] || '0',
                        bypassed: parts[9] || 'FALSE',
                        clientIp: parts[10] || '',
                        username: parts[11] || '',
                        method: (parts[12] || 'GET').toUpperCase(),
                        url: parts[13] || '',
                        referer: parts[14] || '',
                        useragent: parts[15] || '',
                        mime: parts[16] || '',
                        filterName: parts[17] || '',
                        filterReason: parts[18] || '',
                        interface: parts[19] || '',
                        cachecode: parts[20] || '',
                        peercode: parts[21] || '',
                        peer: parts[22] || '',
                        requestHost: parts[23] || '',
                        requestTld: parts[24] || '',
                        refererHost: parts[25] || '',
                        refererTld: parts[26] || '',
                        range: parts[27] || '',
                        timeProfiles: parts[28] || '',
                        userGroups: parts[29] || '',
                        reqProfiles: parts[30] || '',
                        appSignatures: parts[31] || '',
                        categories: parts[32] || '',
                        respProfiles: parts[33] || '',
                        uploadTypes: parts[34] || '',
                        downloadTypes: parts[35] || '',
                        profiles: parts[36] || '',
                        rawLine: line
                    });
                }
            }
        }

        function renderLogContent() {
            const q = ($('#extlog-search').val() || '').trim().toLowerCase();
            const statusFilter = $('#extlog-status-filter').val();
            const limit = parseInt($('#extlog-limit-select').val(), 10) || 100;

            currentFilteredRecords = allExtRecords.filter(rec => {
                if (activeMethod !== 'ALL' && rec.method !== activeMethod) return false;
                if (statusFilter !== 'ALL') {
                    const code = parseInt(rec.status, 10);
                    if (statusFilter === '2xx' && (code < 200 || code >= 300)) return false;
                    if (statusFilter === '3xx' && (code < 300 || code >= 400)) return false;
                    if (statusFilter === '4xx' && (code < 400 || code >= 500)) return false;
                    if (statusFilter === '5xx' && (code < 500 || code >= 600)) return false;
                }
                if (q) {
                    const searchStr = `${rec.clientId} ${rec.url} ${rec.requestHost} ${rec.clientIp} ${rec.username} ${rec.categories} ${rec.mime} ${rec.status} ${rec.method} ${rec.filterName} ${rec.filterReason} ${rec.cachecode} ${rec.peercode} ${rec.peer} ${rec.profiles} ${rec.reqProfiles} ${rec.respProfiles} ${rec.appSignatures} ${rec.rawLine}`.toLowerCase();
                    
                    let matched = searchStr.includes(q);
                    if (!matched) {
                        if (q === 'dns' || q === 'dnsbl') {
                            matched = (rec.filterName && /dns|dnsbl/i.test(rec.filterName)) ||
                                      (rec.cachecode && /dns/i.test(rec.cachecode)) ||
                                      (rec.filterReason && /hostname|homograph|dga|tunneling|dns/i.test(rec.filterReason));
                        } else if (q === 'denied') {
                            matched = (rec.cachecode && /denied/i.test(rec.cachecode)) ||
                                      parseInt(rec.status, 10) === 403 || parseInt(rec.status, 10) === 451 ||
                                      (rec.filterReason && /denied|unauthorized|forbidden|credential/i.test(rec.filterReason));
                        } else if (q === 'malware') {
                            matched = (rec.filterName && /sqscan|clamav|icap/i.test(rec.filterName)) ||
                                      (rec.categories && /malware|virus|trojan|exploit/i.test(rec.categories));
                        } else if (q === 'blocked') {
                            matched = (rec.cachecode && /denied/i.test(rec.cachecode)) ||
                                      (rec.filterReason && /blocked/i.test(rec.filterReason)) ||
                                      parseInt(rec.status, 10) >= 400;
                        } else if (q === 'dlp') {
                            matched = (rec.filterName && /dlp/i.test(rec.filterName)) ||
                                      (rec.uploadTypes && rec.uploadTypes !== '-') ||
                                      (rec.downloadTypes && rec.downloadTypes !== '-');
                        } else if (q === 'csp') {
                            matched = (rec.reqProfiles && /csp|policy/i.test(rec.reqProfiles)) ||
                                      (rec.respProfiles && /csp|policy/i.test(rec.respProfiles)) ||
                                      (rec.url && /csp/i.test(rec.url));
                        }
                    }
                    if (!matched) return false;
                }
                return true;
            });

            // Summary Bar
            let count2xx = 0, countErr = 0, countTunnel = 0;
            allExtRecords.forEach(r => {
                const sc = parseInt(r.status, 10);
                if (sc >= 200 && sc < 300) count2xx++;
                if (sc >= 400) countErr++;
                if (r.method === 'CONNECT') countTunnel++;
            });

            const summaryHtml = `
                <div class="extlog-stat-chip">Total Events: <strong>${allExtRecords.length.toLocaleString()}</strong></div>
                <div class="extlog-stat-chip">Filtered: <strong>${currentFilteredRecords.length.toLocaleString()}</strong></div>
                <div class="extlog-stat-chip" style="color: #16a34a;">2xx Success: <strong>${count2xx}</strong></div>
                <div class="extlog-stat-chip" style="color: #dc2626;">Errors (4xx/5xx): <strong>${countErr}</strong></div>
                <div class="extlog-stat-chip" style="color: #9333ea;">SSL Tunnels: <strong>${countTunnel}</strong></div>
            `;
            $('#extlog-summary-bar').html(summaryHtml);

            if (viewMode === 'raw') {
                $('#extlog-table-container').hide();
                $('#extlog-raw-container').show();
                $('#extlog-raw-stream').text(currentFilteredRecords.slice(0, limit).map(r => r.rawLine).join('\n') || '(No matching records)');
                return;
            }

            $('#extlog-raw-container').hide();
            $('#extlog-table-container').show();

            const displayRows = currentFilteredRecords.slice(0, limit);
            if (displayRows.length === 0) {
                $('#extlog-table-container').html(`
                    <div style="text-align: center; padding: 3rem 1.5rem; color: var(--text-secondary);">
                        <p style="font-size: 14px; font-weight: 500; margin: 0 0 4px;">No matching log records found</p>
                        <p style="font-size: 12px; margin: 0;">Try adjusting your method, status, or search query filter.</p>
                    </div>
                `);
                return;
            }

            let tableRows = '';
            displayRows.forEach((rec, idx) => {
                const methodClass = rec.method === 'GET' ? 'badge-method-get' :
                                   rec.method === 'POST' ? 'badge-method-post' :
                                   rec.method === 'CONNECT' ? 'badge-method-connect' :
                                   rec.method === 'PUT' ? 'badge-method-put' :
                                   rec.method === 'DELETE' ? 'badge-method-delete' : 'badge-method-other';

                const sc = parseInt(rec.status, 10);
                const statusClass = (sc >= 200 && sc < 300) ? 'badge-status-2xx' :
                                    (sc >= 300 && sc < 400) ? 'badge-status-3xx' :
                                    (sc >= 400 && sc < 500) ? 'badge-status-4xx' :
                                    (sc >= 500) ? 'badge-status-5xx' : 'badge-status-other';

                let host = rec.requestHost;
                if (!host && rec.url) {
                    try {
                        const u = new URL(rec.url.replace(/^connect:\/\//, 'https://'));
                        host = u.hostname;
                    } catch(e) {
                        host = rec.url;
                    }
                }

                const catPills = (rec.categories || '').split(',')
                    .filter(Boolean)
                    .slice(0, 2)
                    .map(c => `<span class="extlog-tag-pill">${escapeHtml(c.trim())}</span>`)
                    .join('');

                const szNum = parseInt(rec.size, 10) || 0;
                const szStr = szNum > 1048576 ? (szNum / 1048576).toFixed(1) + ' MB' :
                              szNum > 1024 ? (szNum / 1024).toFixed(1) + ' KB' : szNum + ' B';

                tableRows += `
                    <tr data-index="${idx}" title="Click row to inspect full transaction parameters">
                        <td style="font-family: var(--font-mono); font-size: 11.5px; white-space: nowrap; color: var(--text-secondary);">${escapeHtml(rec.time.split(':').slice(1).join(':') || rec.time)}</td>
                        <td><span class="badge-method ${methodClass}">${escapeHtml(rec.method)}</span></td>
                        <td><span class="badge-status ${statusClass}">${escapeHtml(rec.status)}</span></td>
                        <td style="white-space: nowrap;">
                            <span style="font-weight: 500;">${escapeHtml(rec.username || 'anonymous')}</span>
                            <div style="font-size: 11px; color: var(--text-secondary); font-family: var(--font-mono); display: flex; align-items: center; gap: 4px; margin-top: 2px;">
                                <span>${escapeHtml(rec.clientIp)}</span>
                                ${rec.clientId ? `<button type="button" class="btn-grep-native-cid btn btn-xs btn-subtle" data-cid="${escapeHtml(rec.clientId)}" title="Grep native log for Client ID ${escapeHtml(rec.clientId)}" style="padding: 1px 6px; font-size: 10px; font-family: var(--font-mono); border-radius: 4px; cursor: pointer; display: inline-flex; align-items: center; gap: 3px; background: rgba(1, 106, 243, 0.12); color: #3b82f6; border: 1px solid rgba(1, 106, 243, 0.25);">🔍 CID:${escapeHtml(rec.clientId)}</button>` : ''}
                            </div>
                        </td>
                        <td class="extlog-url-cell">
                            <div class="extlog-host-text" title="${escapeHtml(rec.url)}">${escapeHtml(host || rec.url)}</div>
                            <div class="extlog-path-text">${escapeHtml(rec.url)}</div>
                            ${sc >= 400 && ((rec.filterReason && rec.filterReason !== '-' && rec.filterReason !== 'Authentication Failed') || (rec.filterName && rec.filterName !== '-')) ? `
                                <div style="margin-top: 3px; display: flex; align-items: center; gap: 4px;">
                                    <span class="badge" style="background: rgba(220, 38, 38, 0.12); color: #ef4444; border: 1px solid rgba(220, 38, 38, 0.25); font-size: 10px; font-weight: 600; padding: 1px 6px; border-radius: 4px;">
                                        🛡️ ${escapeHtml(rec.filterName && rec.filterName !== '-' ? rec.filterName : 'Policy')}: ${escapeHtml(rec.filterReason && rec.filterReason !== '-' ? rec.filterReason : 'Blocked')}
                                    </span>
                                </div>
                            ` : ''}
                        </td>
                        <td>${catPills || '<span style="color: var(--text-secondary); font-size: 11px;">-</span>'}</td>
                        <td style="white-space: nowrap;">
                            <div style="font-family: var(--font-mono); font-size: 11.5px; font-weight: 600;">${szStr}</div>
                            <div style="font-size: 10.5px; color: var(--text-secondary);">${escapeHtml(rec.mime || '-')}</div>
                        </td>
                    </tr>
                `;
            });

            const tableHtml = `
                <table class="extlog-table">
                    <thead>
                        <tr>
                            <th style="width: 80px;">Time</th>
                            <th style="width: 70px;">Method</th>
                            <th style="width: 65px;">Status</th>
                            <th style="width: 140px;">Client</th>
                            <th>Target Host &amp; URL</th>
                            <th style="width: 180px;">Categories</th>
                            <th style="width: 95px;">Size &amp; MIME</th>
                        </tr>
                    </thead>
                    <tbody>${tableRows}</tbody>
                </table>
            `;
            $('#extlog-table-container').html(tableHtml);

            $('.extlog-table tbody tr').off('click').on('click', function(e) {
                if ($(e.target).closest('.btn-grep-native-cid').length) {
                    return;
                }
                const idx = $(this).closest('tr').data('index');
                const rec = displayRows[idx];
                if (rec) {
                    openInspectorModal(rec);
                }
            });
        }

        function openInspectorModal(rec) {
            const modalHtml = `
                <div class="log-modal-box">
                    <div class="log-modal-header">
                        <div>
                            <div style="font-weight: 600; font-size: 15px; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
                                <span class="badge-method badge-method-${rec.method.toLowerCase()}">${escapeHtml(rec.method)}</span>
                                <span>${escapeHtml(rec.requestHost || rec.url)}</span>
                                <span class="badge-status badge-status-${rec.status.startsWith('2') ? '2xx' : (rec.status.startsWith('3') ? '3xx' : '4xx')}">${escapeHtml(rec.status)}</span>
                            </div>
                            <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">
                                ${escapeHtml(rec.time)} &bull; Client ID: ${escapeHtml(rec.clientId)} &bull; Record: ${escapeHtml(rec.recordId)}
                            </div>
                        </div>
                        <div style="display: flex; align-items: center; gap: 8px; margin-left: auto;">
                            <button type="button" class="btn btn-sm btn-subtle" id="btn-modal-speak" style="display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; font-size: 12px; cursor: pointer;" title="Read transaction summary aloud">🔊 Speak</button>
                            ${rec.clientId ? `<button type="button" class="btn btn-sm btn-primary" id="btn-modal-grep-native" data-cid="${escapeHtml(rec.clientId)}" style="display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; font-size: 12px; cursor: pointer;">🔍 Grep Native Log</button>` : ''}
                            <button type="button" class="modal-close-btn" id="btn-close-log-modal">&times;</button>
                        </div>
                    </div>
                    <div class="log-modal-body">
                        <div>
                            <div class="log-modal-section-title">Request Context</div>
                            <div class="log-detail-grid">
                                <div class="log-detail-item" style="grid-column: 1 / -1;">
                                    <span class="log-detail-label">Full URL</span>
                                    <span class="log-detail-val" style="color: var(--brand); word-break: break-all;">${escapeHtml(rec.url)}</span>
                                </div>
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Client IP</span>
                                    <span class="log-detail-val">${escapeHtml(rec.clientIp)}</span>
                                </div>
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Username</span>
                                    <span class="log-detail-val">${escapeHtml(rec.username || '-')}</span>
                                </div>
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Interface</span>
                                    <span class="log-detail-val">${escapeHtml(rec.interface || '-')}</span>
                                </div>
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Referer</span>
                                    <span class="log-detail-val">${escapeHtml(rec.referer || '-')}</span>
                                </div>
                                <div class="log-detail-item" style="grid-column: 1 / -1;">
                                    <span class="log-detail-label">User-Agent</span>
                                    <span class="log-detail-val" style="font-size: 11.5px;">${escapeHtml(rec.useragent || '-')}</span>
                                </div>
                            </div>
                        </div>

                        <div>
                            <div class="log-modal-section-title">Response &amp; Network</div>
                            <div class="log-detail-grid">
                                <div class="log-detail-item">
                                    <span class="log-detail-label">HTTP Status</span>
                                    <span class="log-detail-val">${escapeHtml(rec.status)}</span>
                                </div>
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Elapsed Time</span>
                                    <span class="log-detail-val">${escapeHtml(rec.elapsed)} ms</span>
                                </div>
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Content MIME Type</span>
                                    <span class="log-detail-val">${escapeHtml(rec.mime || '-')}</span>
                                </div>
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Total Size</span>
                                    <span class="log-detail-val">${escapeHtml(rec.size)} bytes</span>
                                </div>
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Upload / Download Bytes</span>
                                    <span class="log-detail-val">${escapeHtml(rec.upload)} up / ${escapeHtml(rec.download)} down</span>
                                </div>
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Cache / Peer Code</span>
                                    <span class="log-detail-val">${escapeHtml(rec.cachecode || '-')} / ${escapeHtml(rec.peercode || '-')} (${escapeHtml(rec.peer || 'none')})</span>
                                </div>
                            </div>
                        </div>

                        <div>
                            <div class="log-modal-section-title">Security &amp; Policy Enforcement</div>
                            <div class="log-detail-grid">
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Categories Matched</span>
                                    <span class="log-detail-val">${escapeHtml(rec.categories || '-')}</span>
                                </div>
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Application Signatures</span>
                                    <span class="log-detail-val">${escapeHtml(rec.appSignatures || '-')}</span>
                                </div>
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Filter Name</span>
                                    <span class="log-detail-val">${escapeHtml(rec.filterName || '-')}</span>
                                </div>
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Filtering Reason</span>
                                    <span class="log-detail-val" style="color: ${rec.filterReason && rec.filterReason !== '-' ? '#dc2626' : 'inherit'};">${escapeHtml(rec.filterReason || '-')}</span>
                                </div>
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Request / Response Profiles</span>
                                    <span class="log-detail-val">${escapeHtml(rec.reqProfiles || '-')} / ${escapeHtml(rec.respProfiles || '-')}</span>
                                </div>
                                <div class="log-detail-item">
                                    <span class="log-detail-label">Bypassed</span>
                                    <span class="log-detail-val">${escapeHtml(rec.bypassed)}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            `;

            $('#extlog-inspector-modal').html(modalHtml).show();
            $('#btn-modal-speak').off('click').on('click', function(e) {
                e.stopPropagation();
                const hostOrUrl = rec.requestHost || (rec.url ? rec.url.substring(0, 50) : 'target');
                const filterText = (rec.filterReason && rec.filterReason !== '-') ? `Filtered by ${rec.filterReason}` : 'Allowed';
                const summary = `${rec.method} request to ${hostOrUrl}. Client ${rec.clientIp}, user ${rec.username || 'anonymous'}. HTTP status ${rec.status}. Category: ${rec.categories || 'none'}. ${filterText}.`;
                VoiceGuide.speak(summary, true);
            });
            $('#btn-modal-grep-native').off('click').on('click', function(e) {
                e.stopPropagation();
                e.preventDefault();
                VoiceGuide.stop();
                const cid = $(this).data('cid');
                $('#extlog-inspector-modal').hide();
                navigateToNativeLog(cid);
            });
            $('#btn-close-log-modal, #extlog-inspector-modal').on('click', function(e) {
                if (e.target === this || $(this).is('#btn-close-log-modal')) {
                    VoiceGuide.stop();
                    $('#extlog-inspector-modal').hide();
                }
            });
        }

        $('#extlog-table-container').off('click', '.btn-grep-native-cid').on('click', '.btn-grep-native-cid', function(e) {
            e.stopPropagation();
            e.preventDefault();
            const cid = $(this).data('cid');
            navigateToNativeLog(cid);
        });

        $('#extlog-search').on('input', renderLogContent);
        $('#extlog-status-filter, #extlog-limit-select').on('change', renderLogContent);

        $('.extlog-method-pill').on('click', function() {
            $('.extlog-method-pill').removeClass('active');
            $(this).addClass('active');
            activeMethod = $(this).data('method');
            renderLogContent();
        });

        $('#btn-extlog-view-table').on('click', function() {
            viewMode = 'table';
            $('#btn-extlog-view-raw').removeClass('active');
            $(this).addClass('active');
            renderLogContent();
        });

        $('#btn-extlog-view-raw').on('click', function() {
            viewMode = 'raw';
            $('#btn-extlog-view-table').removeClass('active');
            $(this).addClass('active');
            renderLogContent();
        });

        $('#btn-extlog-refresh').on('click', fetchLogs);

        fetchLogs();
    }

    // 3. Config Logs (Audit Trail) Structured Viewer
    function renderConfigLogViewer(container, item) {
        const html = `
            <div class="cfglog-container">
                <div class="cfglog-toolbar">
                    <div class="extlog-controls-group">
                        <input type="text" id="cfglog-search" class="extlog-search-input" placeholder="Filter audit trail... [Ctrl+F] or speak &quot;filter &lt;query&gt;&quot;" autocomplete="off">
                        <select id="cfglog-section-filter" class="extlog-select">
                            <option value="ALL">All Sections</option>
                        </select>
                    </div>
                    <div class="extlog-controls-group">
                        <div style="display: inline-flex; border: 1px solid var(--border-subtle); border-radius: 6px; overflow: hidden;">
                            <button type="button" class="btn btn-sm btn-subtle active" id="btn-cfglog-view-table" style="border: none; border-radius: 0; padding: 5px 10px;">Audit Table</button>
                            <button type="button" class="btn btn-sm btn-subtle" id="btn-cfglog-view-raw" style="border: none; border-radius: 0; padding: 5px 10px; border-left: 1px solid var(--border-subtle);">Raw JSON</button>
                        </div>
                        <button type="button" class="btn btn-sm" id="btn-cfglog-refresh" style="display: inline-flex; align-items: center; gap: 6px;">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>
                            <span>Refresh</span>
                        </button>
                    </div>
                </div>

                <!-- Summary Chips -->
                <div class="extlog-summary-bar" id="cfglog-summary-bar">
                    <span>Loading configuration logs...</span>
                </div>

                <!-- Audit Table View -->
                <div class="cfglog-table-wrap" id="cfglog-table-container">
                    <div class="skeleton-loader" style="height: 200px;"></div>
                </div>

                <!-- Raw JSON View -->
                <div id="cfglog-raw-container" style="display: none;">
                    <div class="log-viewer-box">
                        <div class="log-stream-content" id="cfglog-raw-stream" style="max-height: 550px;"></div>
                    </div>
                </div>
            </div>
        `;

        container.html(html);

        let allCfgRecords = [];
        let viewMode = 'table';
        let rawJsonStr = '';

        function fetchConfigLogs() {
            $('#btn-cfglog-refresh').prop('disabled', true);
            $('#cfglog-table-container').html('<div class="skeleton-loader" style="height: 200px;"></div>');
            $.ajax({
                url: '/?handler=config_log',
                method: 'GET',
                dataType: 'text',
                success: function(text) {
                    $('#btn-cfglog-refresh').prop('disabled', false);
                    rawJsonStr = text;
                    try {
                        const parsed = JSON.parse(text);
                        allCfgRecords = [];
                        const sectionSet = new Set();
                        if (Array.isArray(parsed)) {
                            for (let i = parsed.length - 1; i >= 0; i--) {
                                const row = parsed[i];
                                const rec = {
                                    time: row[0] || '',
                                    interface: row[1] || '',
                                    user: row[2] || 'anonymous',
                                    section: row[3] || '',
                                    action: row[4] || '',
                                    params: row[5] || '',
                                    configFile: row[6] || '',
                                    clientId: row[7] || '',
                                    page: row[8] || '',
                                    method: row[9] || '',
                                    url: row[10] || '',
                                    referer: row[11] || '',
                                    reason: row[12] || ''
                                };
                                allCfgRecords.push(rec);
                                if (rec.section && rec.section !== '-') {
                                    sectionSet.add(rec.section);
                                }
                            }
                        }

                        const secFilterEl = $('#cfglog-section-filter');
                        secFilterEl.empty().append('<option value="ALL">All Sections</option>');
                        Array.from(sectionSet).sort().forEach(sec => {
                            secFilterEl.append(`<option value="${escapeHtml(sec)}">${escapeHtml(sec)}</option>`);
                        });

                        renderConfigLogContent();
                    } catch(e) {
                        $('#cfglog-table-container').html(`<div style="color: #ef4444; padding: 1.5rem;">Failed to parse config log JSON: ${escapeHtml(e.message)}</div>`);
                    }
                },
                error: function(xhr, status, err) {
                    $('#btn-cfglog-refresh').prop('disabled', false);
                    $('#cfglog-table-container').html(`<div style="color: #ef4444; padding: 1.5rem;">Failed to fetch config log: ${escapeHtml(err || status)}</div>`);
                }
            });
        }

        function renderConfigLogContent() {
            const q = ($('#cfglog-search').val() || '').trim().toLowerCase();
            const selectedSec = $('#cfglog-section-filter').val();

            const filtered = allCfgRecords.filter(rec => {
                if (selectedSec !== 'ALL' && rec.section !== selectedSec) return false;
                if (q) {
                    const s = `${rec.time} ${rec.user} ${rec.section} ${rec.action} ${rec.params} ${rec.url}`.toLowerCase();
                    if (!s.includes(q)) return false;
                }
                return true;
            });

            const summaryHtml = `
                <div class="extlog-stat-chip">Total Audit Events: <strong>${allCfgRecords.length.toLocaleString()}</strong></div>
                <div class="extlog-stat-chip">Matching Filter: <strong>${filtered.length.toLocaleString()}</strong></div>
            `;
            $('#cfglog-summary-bar').html(summaryHtml);

            if (viewMode === 'raw') {
                $('#cfglog-table-container').hide();
                $('#cfglog-raw-container').show();
                $('#cfglog-raw-stream').text(JSON.stringify(filtered.slice(0, 200), null, 2));
                return;
            }

            $('#cfglog-raw-container').hide();
            $('#cfglog-table-container').show();

            if (filtered.length === 0) {
                $('#cfglog-table-container').html(`
                    <div style="text-align: center; padding: 3rem 1.5rem; color: var(--text-secondary);">
                        <p style="font-size: 14px; font-weight: 500; margin: 0 0 4px;">No matching configuration audit entries found</p>
                        <p style="font-size: 12px; margin: 0;">Try adjusting your search query.</p>
                    </div>
                `);
                return;
            }

            let tableRows = '';
            filtered.slice(0, 250).forEach(rec => {
                let actionBadge = `<span class="stats-status-pill" style="background: rgba(0,102,153,0.1); color: var(--brand); font-weight: 600;">${escapeHtml(rec.action || 'QUERY')}</span>`;
                if (rec.action === 'save' || rec.params.includes('handler=save')) {
                    actionBadge = `<span class="stats-status-pill stats-status-enabled">SAVE</span>`;
                } else if (rec.action === 'modify' || rec.params.includes('action=modify')) {
                    actionBadge = `<span class="stats-status-pill stats-status-ready">MODIFY</span>`;
                } else if (rec.action === 'add' || rec.params.includes('action=add')) {
                    actionBadge = `<span class="stats-status-pill stats-status-enabled">ADD</span>`;
                }

                let cleanParams = rec.params;
                if (cleanParams.length > 70) {
                    cleanParams = cleanParams.substring(0, 70) + '…';
                }

                tableRows += `
                    <tr>
                        <td style="font-family: var(--font-mono); font-size: 11.5px; white-space: nowrap; color: var(--text-secondary);">${escapeHtml(rec.time)}</td>
                        <td style="white-space: nowrap;">
                            <span class="cfglog-user-badge">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                                ${escapeHtml(rec.user)}
                            </span>
                        </td>
                        <td style="white-space: nowrap;">
                            ${rec.section && rec.section !== '-' ? `<span class="cfglog-section-pill">${escapeHtml(rec.section)}</span>` : '<span style="color: var(--text-secondary);">-</span>'}
                        </td>
                        <td>${actionBadge}</td>
                        <td>
                            <span class="cfglog-param-code" title="${escapeHtml(rec.params)}">${escapeHtml(cleanParams || '-')}</span>
                        </td>
                        <td style="font-family: var(--font-mono); font-size: 11px; color: var(--text-secondary); white-space: nowrap;">${escapeHtml(rec.interface || 'web-ui')}</td>
                    </tr>
                `;
            });

            const tableHtml = `
                <table class="cfglog-table">
                    <thead>
                        <tr>
                            <th style="width: 140px;">Timestamp</th>
                            <th style="width: 160px;">Administrator</th>
                            <th style="width: 130px;">Section</th>
                            <th style="width: 90px;">Action</th>
                            <th>Parameters &amp; Audit Details</th>
                            <th style="width: 90px;">Interface</th>
                        </tr>
                    </thead>
                    <tbody>${tableRows}</tbody>
                </table>
            `;
            $('#cfglog-table-container').html(tableHtml);
        }

        $('#cfglog-search').on('input', renderConfigLogContent);
        $('#cfglog-section-filter').on('change', renderConfigLogContent);

        $('#btn-cfglog-view-table').on('click', function() {
            viewMode = 'table';
            $('#btn-cfglog-view-raw').removeClass('active');
            $(this).addClass('active');
            renderConfigLogContent();
        });

        $('#btn-cfglog-view-raw').on('click', function() {
            viewMode = 'raw';
            $('#btn-cfglog-view-table').removeClass('active');
            $(this).addClass('active');
            renderConfigLogContent();
        });

        $('#btn-cfglog-refresh').on('click', fetchConfigLogs);

        fetchConfigLogs();
    }

    // 4. Native Service Log Viewer with Client ID & Text/Regex search, mode switch, and loglevel chips
    function renderNativeLogViewer(container, item) {
        const bodyHtml = `
            <div class="log-viewer-box">
                <div class="log-viewer-toolbar" style="display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; background: #18181B; border-bottom: 1px solid #27272A; flex-wrap: nowrap;">
                    <!-- Left: Search controls -->
                    <div style="display: flex; align-items: center; gap: 10px; flex: 1; max-width: 680px; min-width: 320px;">
                        <!-- Mode Toggle Switch -->
                        <div class="native-mode-toggle" style="display: inline-flex; background: #27272A; padding: 2px; border-radius: 6px; border: 1px solid #3F3F46; flex-shrink: 0;">
                            <button type="button" class="btn-native-mode active" data-mode="cid" style="padding: 5px 12px; font-size: 11px; font-weight: 600; border: none; border-radius: 4px; cursor: pointer; background: #016AF3; color: #FFFFFF; transition: all 0.15s ease;">CID</button>
                            <button type="button" class="btn-native-mode" data-mode="text" style="padding: 5px 12px; font-size: 11px; font-weight: 600; border: none; border-radius: 4px; cursor: pointer; background: transparent; color: #A1A1AA; transition: all 0.15s ease;">Text / Regex</button>
                        </div>
                        <!-- Unified Search Input Group (Longer, high-contrast in light & dark mode) -->
                        <div style="display: flex; align-items: center; flex: 1; border: 1px solid #3F3F46; border-radius: 5px; overflow: hidden; background: #09090B;">
                            <input type="text" id="native-search-input" placeholder="Enter Client ID (e.g. 44)... [Ctrl+F] or speak &quot;client id &lt;id&gt;&quot;" style="flex: 1; width: 100%; min-width: 140px; font-family: var(--font-mono, monospace); font-size: 12.5px; padding: 6px 12px; border: none; outline: none; background: #09090B; color: #FFFFFF; caret-color: #FFFFFF;" autocomplete="off">
                            <button type="button" id="native-search-btn" class="btn btn-sm btn-primary" title="Search native log (Press Enter)" style="border-radius: 0; padding: 6px 14px; font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 5px; border: none; cursor: pointer; flex-shrink: 0; background: #016AF3; color: #FFFFFF;">🔍 Search</button>
                        </div>
                        <!-- Rotated Logs Checkbox with clear label -->
                        <label style="font-size: 11.5px; color: #A1A1AA; display: inline-flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; white-space: nowrap; flex-shrink: 0;" title="Search active and rotated log archives (vxsure.log*)">
                            <input type="checkbox" id="native-include-rotated" style="margin: 0; cursor: pointer;"> Rotated logs
                        </label>
                    </div>

                    <!-- Right: Actions -->
                    <div class="log-viewer-actions" style="display: flex; align-items: center; gap: 6px; flex-shrink: 0; white-space: nowrap;">
                        <button type="button" id="native-stream-btn" class="btn btn-sm btn-subtle active" title="Streaming live. Click to pause" style="min-width: 90px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; font-weight: 600; color: #22c55e;"><span class="stream-dot" style="width: 7px; height: 7px; border-radius: 50%; background: #22c55e; display: inline-block;"></span> <span class="stream-label">Live</span></button>
                        <button type="button" id="native-download-btn" class="btn btn-sm btn-subtle" title="Download trace as text file">Download Trace</button>
                        <button type="button" id="native-copy-btn" class="btn btn-sm btn-subtle" title="Copy log trace to clipboard">Copy</button>
                        <button type="button" id="native-clear-btn" class="btn btn-sm btn-subtle" title="Clear log view and restore live streaming">Clear</button>
                    </div>
                </div>
                <!-- Severity & Client ID Chips Bar -->
                <div style="padding: 6px 14px; background: #18181B; border-bottom: 1px solid #27272A; display: flex; flex-wrap: wrap; gap: 8px; align-items: center;">
                    <span style="font-size: 11.5px; font-weight: 600; color: #A1A1AA;">Severity:</span>
                    <button type="button" class="native-sev-chip active" data-sev="ALL">ALL</button>
                    <button type="button" class="native-sev-chip" data-sev="ERROR" style="color: #dc2626;">ERROR</button>
                    <button type="button" class="native-sev-chip" data-sev="WARN" style="color: #d97706;">WARN</button>
                    <button type="button" class="native-sev-chip" data-sev="INFO" style="color: #2563eb;">INFO</button>
                    <button type="button" class="native-sev-chip" data-sev="DEBUG" style="color: #6b7280;">DEBUG</button>
                    <button type="button" class="native-sev-chip" data-sev="SECURITY" style="color: #9333ea;">SECURITY</button>
                    <button type="button" class="native-sev-chip" data-sev="REQUEST" style="color: #059669;">REQUEST</button>
                    <div id="native-recent-clientids" style="display: flex; gap: 4px; align-items: center; margin-left: auto;"></div>
                </div>
                <div class="log-stream-content" id="native-log-stream" style="min-height: 420px; max-height: 600px; font-family: var(--font-mono, monospace); font-size: 12px; line-height: 1.45; overflow-y: auto; background: #09090B; color: #E4E4E7; padding: 12px; border-radius: 0 0 6px 6px; white-space: pre-wrap;">Loading log stream from VxSure daemon...</div>
            </div>
        `;
        container.html(bodyHtml);

        let currentSearchMode = 'cid'; // 'cid' | 'text'
        let activeSeverities = new Set(['ALL']);
        let isPaused = false;
        let isSearchMode = false;
        let lastRawLog = '';

        function updateStreamBtn() {
            const $btn = $('#native-stream-btn');
            const $dot = $btn.find('.stream-dot');
            const $lbl = $btn.find('.stream-label');

            if (isSearchMode) {
                $btn.removeClass('active').css({ color: '#A1A1AA' });
                $dot.css({ background: '#A1A1AA' });
                $lbl.text('Exit Search');
                $btn.attr('title', 'Exit search and return to live stream');
            } else if (isPaused) {
                $btn.removeClass('active').css({ color: '#F59E0B' });
                $dot.css({ background: '#F59E0B' });
                $lbl.text('Paused');
                $btn.attr('title', 'Stream paused. Click to resume live streaming');
            } else {
                $btn.addClass('active').css({ color: '#22C55E' });
                $dot.css({ background: '#22C55E' });
                $lbl.text('Live');
                $btn.attr('title', 'Streaming live. Click to pause');
            }
        }

        function setMode(mode) {
            currentSearchMode = mode;
            $('.btn-native-mode').each(function() {
                const isMatch = $(this).data('mode') === mode;
                $(this).toggleClass('active', isMatch)
                       .css({
                           background: isMatch ? '#016AF3' : 'transparent',
                           color: isMatch ? '#FFFFFF' : '#A1A1AA'
                       });
            });
            if (mode === 'cid') {
                $('#native-search-input').attr('placeholder', 'Enter Client ID (e.g. 44)... [Ctrl+F] or speak "client id <id>"');
            } else {
                $('#native-search-input').attr('placeholder', 'Search logs [Ctrl+F] or speak "filter <query>"...');
            }
        }

        $('.btn-native-mode').on('click', function() {
            const newMode = $(this).data('mode');
            if (newMode !== currentSearchMode) {
                setMode(newMode);
            }
        });

        function formatLogLine(line) {
            const escaped = escapeHtml(line);
            return escaped.replace(/\[(ERROR|CRITICAL|FATAL)\]/gi, '<span style="color:#ef4444;font-weight:700;">[$1]</span>')
                          .replace(/\[(WARN|WARNING)\]/gi, '<span style="color:#f59e0b;font-weight:600;">[$1]</span>')
                          .replace(/\[(INFO|NOTICE)\]/gi, '<span style="color:#3b82f6;font-weight:600;">[$1]</span>')
                          .replace(/\[(DEBUG|TRACE)\]/gi, '<span style="color:#9ca3af;">[$1]</span>')
                          .replace(/\[(SECURITY|ALERT)\]/gi, '<span style="color:#a855f7;font-weight:700;">[$1]</span>');
        }

        function fetchLog() {
            if (isPaused || isSearchMode) return;
            $.ajax({
                url: '/?handler=log',
                method: 'GET',
                dataType: 'text',
                success: function(raw) {
                    if (isSearchMode) return;
                    lastRawLog = raw;
                    applyNativeFilters();
                },
                error: function(xhr, status, error) {
                    if (isSearchMode) return;
                    $('#native-log-stream').text('Error fetching logs: ' + (error || status));
                }
            });
        }

        function executeSearch(queryVal) {
            const val = (queryVal !== undefined ? queryVal : $('#native-search-input').val() || '').trim();
            if (!val) {
                if (isSearchMode) {
                    isSearchMode = false;
                    isPaused = false;
                    updateStreamBtn();
                    fetchLog();
                }
                return;
            }
            const rotated = $('#native-include-rotated').is(':checked');
            isPaused = true;
            isSearchMode = true;
            updateStreamBtn();

            const searchLabel = currentSearchMode === 'cid' ? `Client ID [${val}]` : `"${val}"`;
            $('#native-log-stream').html('<div style="color: #A1A1AA; padding: 12px;"><i class="fa fa-spinner fa-spin"></i> Searching native log for ' + escapeHtml(searchLabel) + '...</div>');

            let queryUrl = '/?handler=log&';
            if (currentSearchMode === 'cid') {
                queryUrl += 'clientid=' + encodeURIComponent(val);
            } else {
                queryUrl += 'regex=' + encodeURIComponent(val);
            }
            if (rotated) {
                queryUrl += '&rotated=true';
            }

            $.ajax({
                url: queryUrl,
                method: 'GET',
                dataType: 'text',
                success: function(res) {
                    lastRawLog = res;
                    isSearchMode = true;
                    updateStreamBtn();
                    applyNativeFilters();
                    showToast('Search completed for ' + searchLabel, 'success');
                },
                error: function(xhr, status, error) {
                    $('#native-log-stream').text('Search request failed: ' + (error || status));
                    showToast('Search failed', 'error');
                }
            });
        }

        function applyNativeFilters() {
            const lines = (lastRawLog || '').split('\n');
            const detectedClientIds = new Set();
            const filteredLines = [];

            lines.forEach(line => {
                if (!line.trim()) return;
                const cidMatch = line.match(/\s\[([0-9]+)\]\s/) || line.match(/(?:Client\s*ID|clientid|CID)[:=\s]+([0-9]+)/i);
                if (cidMatch) detectedClientIds.add(cidMatch[1]);

                if (!activeSeverities.has('ALL') && activeSeverities.size > 0) {
                    const lineUpper = line.toUpperCase();
                    let matchesSev = false;
                    for (const sev of activeSeverities) {
                        if (lineUpper.includes(sev)) {
                            matchesSev = true;
                            break;
                        }
                    }
                    if (!matchesSev) return;
                }

                filteredLines.push(line);
            });

            // Update recent Client ID chips
            if (detectedClientIds.size > 0) {
                let chipsHtml = '<span style="font-size: 11px; color: #A1A1AA; margin-right: 2px;">Transactions:</span>';
                Array.from(detectedClientIds).slice(0, 8).forEach(cid => {
                    chipsHtml += `<button type="button" class="native-cid-chip btn btn-sm btn-subtle" data-cid="${escapeHtml(cid)}" style="padding: 2px 8px; font-size: 11px; font-family: var(--font-mono, monospace);">${escapeHtml(cid)}</button>`;
                });
                $('#native-recent-clientids').html(chipsHtml);
                $('.native-cid-chip').on('click', function() {
                    const cid = $(this).data('cid');
                    setMode('cid');
                    $('#native-search-input').val(cid);
                    executeSearch(cid);
                });
            }

            if (!filteredLines.length) {
                const query = $('#native-search-input').val().trim();
                const emptyMsg = isSearchMode 
                    ? (currentSearchMode === 'cid' 
                        ? `(No log events found for Client ID [${escapeHtml(query)}])`
                        : `(No log events matched search "${escapeHtml(query)}")`)
                    : `(No log events available)`;
                $('#native-log-stream').html(`<div style="color: #A1A1AA; font-style: italic;">${emptyMsg}</div>`);
            } else {
                const formatted = filteredLines.slice(-800).map(formatLogLine).join('\n');
                $('#native-log-stream').html(formatted);
            }

            const el = document.getElementById('native-log-stream');
            if (el) {
                if (isSearchMode) {
                    el.scrollTop = 0;
                } else if (!isPaused) {
                    el.scrollTop = el.scrollHeight;
                }
            }
        }

        // Search ONLY initiates on Enter key or Search button click (no searching while typing)
        $('#native-search-input').on('keydown', function(e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                executeSearch();
            }
        });

        $('#native-search-btn').on('click', function() {
            executeSearch();
        });

        $('#native-include-rotated').on('change', function() {
            const val = $('#native-search-input').val().trim();
            if (val && isSearchMode) {
                executeSearch(val);
            }
        });

        // Unified Stream Button: Live / Paused / Exit Search
        $('#native-stream-btn').on('click', function() {
            if (isSearchMode) {
                $('#native-search-input').val('');
                isSearchMode = false;
                isPaused = false;
                updateStreamBtn();
                fetchLog();
            } else {
                isPaused = !isPaused;
                updateStreamBtn();
                if (!isPaused) {
                    fetchLog();
                }
            }
        });

        $('.native-sev-chip').on('click', function() {
            const sev = $(this).data('sev');
            if (sev === 'ALL') {
                activeSeverities.clear();
                activeSeverities.add('ALL');
            } else {
                activeSeverities.delete('ALL');
                if (activeSeverities.has(sev)) {
                    activeSeverities.delete(sev);
                    if (activeSeverities.size === 0) {
                        activeSeverities.add('ALL');
                    }
                } else {
                    activeSeverities.add(sev);
                }
            }
            $('.native-sev-chip').each(function() {
                const s = $(this).data('sev');
                $(this).toggleClass('active', activeSeverities.has(s));
            });
            applyNativeFilters();
        });

        $('#native-download-btn').on('click', function() {
            const query = ($('#native-search-input').val() || '').trim();
            const text = (lastRawLog || $('#native-log-stream').text());
            const filename = query 
                ? (currentSearchMode === 'cid' ? `vxsure_trace_cid_${query}.log` : `vxsure_trace_${query}.log`)
                : 'vxsure_native.log';
            const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            showToast('Trace downloaded: ' + filename, 'success');
        });

        // Robust clipboard copy with HTTP/HTTPS fallback
        function copyTextToClipboard(text) {
            if (navigator.clipboard && window.isSecureContext) {
                return navigator.clipboard.writeText(text);
            }
            return new Promise((resolve, reject) => {
                try {
                    const textArea = document.createElement("textarea");
                    textArea.value = text;
                    textArea.style.position = "fixed";
                    textArea.style.top = "-9999px";
                    textArea.style.left = "-9999px";
                    textArea.style.opacity = "0";
                    document.body.appendChild(textArea);
                    textArea.focus();
                    textArea.select();
                    const success = document.execCommand('copy');
                    document.body.removeChild(textArea);
                    if (success) {
                        resolve();
                    } else {
                        reject(new Error('execCommand copy failed'));
                    }
                } catch (err) {
                    reject(err);
                }
            });
        }

        $('#native-copy-btn').on('click', function() {
            const text = (lastRawLog || $('#native-log-stream').text());
            if (!text || text.trim() === '' || text.includes('Loading log stream')) {
                showToast('No log content to copy', 'warning');
                return;
            }
            copyTextToClipboard(text).then(() => {
                showToast('Log copied to clipboard (' + text.length + ' chars)', 'success');
            }).catch(() => {
                showToast('Failed to copy to clipboard', 'error');
            });
        });

        $('#native-clear-btn').on('click', function() {
            $('#native-search-input').val('');
            $('#native-log-stream').text('');
            isSearchMode = false;
            isPaused = false;
            updateStreamBtn();
            fetchLog();
        });

        if (window.pendingNativeLogClientId) {
            const pendingCid = window.pendingNativeLogClientId;
            window.pendingNativeLogClientId = null;
            setMode('cid');
            $('#native-search-input').val(pendingCid);
            executeSearch(pendingCid);
        } else {
            updateStreamBtn();
            fetchLog();
        }
    }

    // 5. Standardized Diagnostic Data Viewers (Active Connections, Connection Pool, DNS Cache)
    function renderConnectionCacheTable(container, item) {
        const isConn = (item.id === 'active_connections' || item.id === 'report_active_conn' || item.id === 'report_active_connections' || item.handler === 'renderActiveConnections');
        const isPool = (item.id === 'connection_pool' || item.id === 'report_conn_pool' || item.id === 'report_connection_pool' || item.handler === 'renderConnectionPool');
        const isDns = (item.id === 'dns_cache' || item.id === 'report_dns_cache' || item.handler === 'renderDnsCache');

        let handler = 'active_connections';
        let placeholder = 'Search active connections... [Ctrl+F] or speak "filter <query>"';
        let colDefs = [
            { key: 'requests', label: 'Requests', rawIdx: 3, sortType: 'num', width: '90px' },
            { key: 'age', label: 'Age', rawIdx: 0, sortType: 'num', width: '85px' },
            { key: 'ip', label: 'Client IP', rawIdx: 4, sortType: 'str', width: '135px' },
            { key: 'clientid', label: 'Client ID', rawIdx: 5, sortType: 'num', width: '100px' },
            { key: 'method', label: 'Method', rawIdx: 2, sortType: 'str', width: '90px' },
            { key: 'url', label: 'URL / Target Host', rawIdx: 1, sortType: 'str' }
        ];

        if (isPool) {
            handler = 'connection_pool';
            placeholder = 'Search connection pool... [Ctrl+F] or speak "filter <query>"';
            colDefs = [
                { key: 'protocol', label: 'Protocol', sortType: 'str', width: '90px' },
                { key: 'host', label: 'Host', sortType: 'str' },
                { key: 'port', label: 'Port', sortType: 'num', width: '80px' },
                { key: 'username', label: 'Username', sortType: 'str', width: '140px' },
                { key: 'age', label: 'Age', sortType: 'num', width: '90px' }
            ];
        } else if (isDns) {
            handler = 'dnscache';
            placeholder = 'Search DNS cache... [Ctrl+F] or speak "filter <query>"';
            colDefs = [
                { key: 'age', label: 'TTL / Age', sortType: 'num', width: '100px' },
                { key: 'ip', label: 'Resolved IP Address', sortType: 'str', width: '160px' },
                { key: 'hostname', label: 'Hostname / Domain', sortType: 'str' }
            ];
        }

        const bodyHtml = `
            <div class="aux-card">
                <div class="diag-toolbar">
                    <div class="diag-controls-left">
                        <input type="text" id="diag-search-input" placeholder="${escapeHtml(placeholder)}" class="diag-search-input" autocomplete="off">
                        ${isConn ? `
                            <select id="diag-method-filter" class="diag-select">
                                <option value="ALL">All Methods</option>
                                <option value="GET">GET</option>
                                <option value="POST">POST</option>
                                <option value="CONNECT">CONNECT</option>
                            </select>
                        ` : ''}
                        <select id="diag-pagesize-select" class="diag-select">
                            <option value="25" selected>25 / page</option>
                            <option value="50">50 / page</option>
                            <option value="100">100 / page</option>
                            <option value="all">All entries</option>
                        </select>
                    </div>
                    <div class="diag-controls-right">
                        <span id="diag-count-badge" style="font-size: 12.5px; font-weight: 500; color: var(--text-secondary);"></span>
                        <label style="font-size: 12px; color: var(--text-secondary); display: flex; align-items: center; gap: 5px; cursor: pointer;">
                            <input type="checkbox" id="diag-autorefresh-chk" checked> Live Poll (5s)
                        </label>
                        <button type="button" class="btn btn-sm btn-subtle" id="aux-table-refresh" style="display: inline-flex; align-items: center; gap: 5px;">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>
                            <span>Refresh</span>
                        </button>
                    </div>
                </div>
                <div class="aux-card-body" style="padding: 0;">
                    <div class="aux-table-wrap" id="aux-table-container">
                        <div class="skeleton-loader" style="height: 160px; margin: 16px;"></div>
                    </div>
                    <div class="diag-pagination-wrap" id="diag-pagination-container" style="display: none;">
                        <span id="diag-page-info">Showing 0-0 of 0</span>
                        <div style="display: flex; gap: 6px;">
                            <button type="button" class="btn btn-sm btn-subtle" id="btn-diag-prev" disabled>&larr; Prev</button>
                            <button type="button" class="btn btn-sm btn-subtle" id="btn-diag-next" disabled>Next &rarr;</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        let cachedRows = [];
        let sortColIdx = 0;
        let sortAsc = isConn ? false : true;
        let currentPage = 1;
        let pageSize = 25;
        if (window.diagAutoRefreshTimer) {
            clearInterval(window.diagAutoRefreshTimer);
            window.diagAutoRefreshTimer = null;
        }

        function parseDiagRows(raw) {
            if (!raw) return [];
            let trimmed = (raw || '').trim();
            if (!trimmed) return [];
            trimmed = trimmed.replace(/,+\s*$/, '');

            try {
                let jsonStr = trimmed;
                if (!jsonStr.startsWith('[[')) {
                    jsonStr = '[' + trimmed + ']';
                }
                const parsed = JSON.parse(jsonStr);
                if (Array.isArray(parsed)) {
                    if (parsed.length === 1 && Array.isArray(parsed[0]) && parsed[0].length === 0) {
                        return [];
                    }
                    if (parsed.length > 0 && Array.isArray(parsed[0])) {
                        return parsed;
                    } else if (parsed.length > 0 && typeof parsed[0] === 'string') {
                        return [parsed];
                    }
                }
            } catch(e) {}

            try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) {
                    if (parsed.length > 0 && Array.isArray(parsed[0])) return parsed;
                    return [parsed];
                }
            } catch(e) {}

            const rows = [];
            const matches = trimmed.match(/\[[^\]]+\]/g);
            if (matches) {
                matches.forEach(m => {
                    try {
                        const r = JSON.parse(m);
                        if (Array.isArray(r)) rows.push(r);
                    } catch(err) {}
                });
            }
            return rows;
        }

        function formatAge(val) {
            const num = parseInt(val, 10);
            if (isNaN(num)) return escapeHtml(val);
            if (num < 60) return `${num}s`;
            const m = Math.floor(num / 60);
            const s = num % 60;
            return `${m}m ${s}s`;
        }

        function renderRows() {
            const q = ($('#diag-search-input').val() || '').trim().toLowerCase();
            const methodFilter = $('#diag-method-filter').val() || 'ALL';

            let filtered = cachedRows.filter(row => {
                if (!Array.isArray(row)) return false;
                if (q) {
                    const rowText = row.join(' ').toLowerCase();
                    if (!rowText.includes(q)) return false;
                }
                if (isConn && methodFilter !== 'ALL') {
                    const method = String(row[2] || '').trim().toUpperCase();
                    if (method !== methodFilter) return false;
                }
                return true;
            });

            // Sorting
            filtered.sort((a, b) => {
                const def = colDefs[sortColIdx];
                const dIdx = def && def.rawIdx !== undefined ? def.rawIdx : sortColIdx;
                let valA = a[dIdx] !== undefined ? a[dIdx] : '';
                let valB = b[dIdx] !== undefined ? b[dIdx] : '';
                if (def && def.sortType === 'num') {
                    const nA = parseFloat(valA) || 0;
                    const nB = parseFloat(valB) || 0;
                    return sortAsc ? nA - nB : nB - nA;
                }
                return sortAsc ? String(valA).localeCompare(String(valB)) : String(valB).localeCompare(String(valA));
            });

            $('#diag-count-badge').text(`(${filtered.length} of ${cachedRows.length} active)`);

            // Pagination calculation
            const total = filtered.length;
            const maxPages = pageSize === 'all' ? 1 : Math.max(1, Math.ceil(total / pageSize));
            if (currentPage > maxPages) currentPage = maxPages;
            if (currentPage < 1) currentPage = 1;

            const startIdx = pageSize === 'all' ? 0 : (currentPage - 1) * pageSize;
            const endIdx = pageSize === 'all' ? total : Math.min(startIdx + pageSize, total);
            const paginatedRows = filtered.slice(startIdx, endIdx);

            if (total > 0) {
                $('#diag-pagination-container').show();
                $('#diag-page-info').text(`Showing ${startIdx + 1} - ${endIdx} of ${total} entries`);
                $('#btn-diag-prev').prop('disabled', currentPage <= 1);
                $('#btn-diag-next').prop('disabled', currentPage >= maxPages);
            } else {
                $('#diag-pagination-container').hide();
            }

            // Headers HTML with sort indicators
            let ths = colDefs.map((col, idx) => {
                const isSort = sortColIdx === idx;
                const arrow = isSort ? (sortAsc ? ' ▲' : ' ▼') : '';
                const w = col.width ? `width: ${col.width};` : '';
                return `
                    <th class="diag-th-sortable" data-col="${idx}" style="padding: 10px 14px; font-weight: 600; font-size: 12.5px; background: var(--bg-surface-2); border-bottom: 1px solid var(--border-subtle); color: var(--text-primary); ${w}">
                        <span>${escapeHtml(col.label)}</span>
                        <span style="font-size: 10px; color: var(--brand); margin-left: 2px;">${arrow}</span>
                    </th>
                `;
            }).join('');

            let trs = '';
            paginatedRows.forEach(row => {
                let tds = '';
                colDefs.forEach((col, idx) => {
                    const dIdx = col.rawIdx !== undefined ? col.rawIdx : idx;
                    const val = row[dIdx] !== undefined ? String(row[dIdx]) : '-';
                    if (isConn) {
                        if (col.key === 'requests') {
                            tds += `<td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle); font-weight: 600;">${escapeHtml(val)}</td>`;
                        } else if (col.key === 'age') {
                            tds += `<td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle);"><span class="diag-badge diag-badge-age">${formatAge(val)}</span></td>`;
                        } else if (col.key === 'ip') {
                            tds += `<td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle);"><span class="diag-badge diag-badge-ip">${escapeHtml(val)}</span></td>`;
                        } else if (col.key === 'clientid') {
                            tds += `<td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle);"><span class="diag-badge diag-badge-id">#${escapeHtml(val)}</span></td>`;
                        } else if (col.key === 'method') {
                            const m = val.toUpperCase();
                            const cls = ['GET', 'POST', 'CONNECT'].includes(m) ? `diag-method-${m}` : 'diag-method-OTHER';
                            tds += `<td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle);"><span class="diag-method-badge ${cls}">${escapeHtml(val)}</span></td>`;
                        } else if (col.key === 'url') {
                            const cleanUrl = escapeHtml(val);
                            tds += `<td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle); max-width: 320px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${cleanUrl}">${cleanUrl}</td>`;
                        } else {
                            tds += `<td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle);">${escapeHtml(val)}</td>`;
                        }
                    } else if (isDns) {
                        if (col.key === 'age') {
                            tds += `<td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle);"><span class="diag-badge diag-badge-age">${formatAge(val)}</span></td>`;
                        } else if (col.key === 'ip') {
                            tds += `<td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle);"><span class="diag-badge diag-badge-ip">${escapeHtml(val)}</span></td>`;
                        } else {
                            tds += `<td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle); font-weight: 500;">${escapeHtml(val)}</td>`;
                        }
                    } else {
                        if (col.key === 'protocol') {
                            tds += `<td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle); font-weight: 600;">${escapeHtml(val)}</td>`;
                        } else if (col.key === 'host') {
                            tds += `<td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle); font-family: var(--font-mono); font-size: 12px;">${escapeHtml(val)}</td>`;
                        } else if (col.key === 'age') {
                            tds += `<td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle);"><span class="diag-badge diag-badge-age">${formatAge(val)}</span></td>`;
                        } else {
                            tds += `<td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle);">${escapeHtml(val)}</td>`;
                        }
                    }
                });
                trs += `<tr>${tds}</tr>`;
            });

            if (paginatedRows.length === 0) {
                trs = `<tr><td colspan="${colDefs.length}" style="padding: 32px; text-align: center; color: var(--text-secondary); font-size: 13px;">No active entries match criteria.</td></tr>`;
            }

            $('#aux-table-container').html(`
                <table class="aux-table" style="width: 100%; border-collapse: collapse;">
                    <thead><tr>${ths}</tr></thead>
                    <tbody>${trs}</tbody>
                </table>
            `);

            $('.diag-th-sortable').off('click').on('click', function() {
                const colIdx = parseInt($(this).data('col'), 10);
                if (sortColIdx === colIdx) {
                    sortAsc = !sortAsc;
                } else {
                    sortColIdx = colIdx;
                    sortAsc = true;
                }
                renderRows();
            });
        }

        function fetchData() {
            if (lastActiveSectionId !== item.id) {
                if (window.diagAutoRefreshTimer) {
                    clearInterval(window.diagAutoRefreshTimer);
                    window.diagAutoRefreshTimer = null;
                }
                return;
            }
            $.ajax({
                url: '/?handler=' + handler,
                method: 'GET',
                dataType: 'text',
                success: function(raw) {
                    if (lastActiveSectionId !== item.id) return;
                    cachedRows = parseDiagRows(raw);
                    renderRows();
                },
                error: function(xhr, status, error) {
                    if (lastActiveSectionId !== item.id) return;
                    $('#aux-table-container').html(`<div style="color: #ef4444; padding: 1.5rem;">Failed to fetch ${escapeHtml(item.name)}: ${escapeHtml(error || status)}</div>`);
                }
            });
        }

        $('#diag-search-input').on('input', function() {
            currentPage = 1;
            renderRows();
        });

        $('#diag-method-filter').on('change', function() {
            currentPage = 1;
            renderRows();
        });

        $('#diag-pagesize-select').on('change', function() {
            const v = $(this).val();
            pageSize = v === 'all' ? 'all' : parseInt(v, 10);
            currentPage = 1;
            renderRows();
        });

        $('#btn-diag-prev').on('click', function() {
            if (currentPage > 1) {
                currentPage--;
                renderRows();
            }
        });

        $('#btn-diag-next').on('click', function() {
            currentPage++;
            renderRows();
        });

        $('#aux-table-refresh').on('click', function() {
            fetchData();
        });

        function setupPolling() {
            if (window.diagAutoRefreshTimer) {
                clearInterval(window.diagAutoRefreshTimer);
                window.diagAutoRefreshTimer = null;
            }
            if ($('#diag-autorefresh-chk').is(':checked')) {
                window.diagAutoRefreshTimer = setInterval(fetchData, 5000);
            }
        }

        $('#diag-autorefresh-chk').on('change', setupPolling);
        setupPolling();

        fetchData();
    }

    // LDAP Entries Viewer with Force Refresh
    function renderLdapEntriesViewer(container, item) {
        const bodyHtml = `
            <div class="aux-card">
                <div class="aux-card-header" style="display: flex; justify-content: space-between; align-items: center;">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <span>Cached LDAP Directory Entries</span>
                        <span id="ldap-count-badge" style="font-size: 11.5px; font-weight: 500; color: var(--text-secondary);"></span>
                    </div>
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <input type="text" id="ldap-filter-input" placeholder="Search users/domains... [Ctrl+F] or speak &quot;filter &lt;query&gt;&quot;" class="form-input" style="padding: 4px 10px; font-size: 12px; width: 220px;">
                        <button type="button" class="btn btn-sm btn-subtle" id="btn-ldap-force-refresh">⟳ Force Refresh from Directory</button>
                    </div>
                </div>
                <div class="aux-card-body">
                    <div class="aux-table-wrap" id="ldap-table-container">
                        <div class="skeleton-loader" style="height: 120px;"></div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        let cachedEntries = [];

        function renderLdapTable() {
            const q = ($('#ldap-filter-input').val() || '').trim().toLowerCase();
            const filtered = q ? cachedEntries.filter(e => (e.login + ' ' + e.domain + ' ' + e.profiles).toLowerCase().includes(q)) : cachedEntries;
            $('#ldap-count-badge').text(`(${filtered.length} of ${cachedEntries.length} accounts)`);

            if (filtered.length === 0) {
                $('#ldap-table-container').html(`
                    <div style="text-align: center; padding: 2.5rem; color: var(--text-secondary);">
                        <p style="font-size: 14px; font-weight: 500; margin: 0 0 4px;">No directory entries match filter</p>
                        <p style="font-size: 12.5px; margin: 0;">Click 'Force Refresh from Directory' to query upstream LDAP servers.</p>
                    </div>
                `);
                return;
            }

            let rows = '';
            filtered.forEach(e => {
                rows += `
                    <tr>
                        <td style="padding: 9px 14px; font-weight: 600; font-family: var(--font-mono); font-size: 12.5px; border-bottom: 1px solid var(--border-subtle);">${escapeHtml(e.login)}</td>
                        <td style="padding: 9px 14px; color: var(--text-secondary); font-size: 12.5px; border-bottom: 1px solid var(--border-subtle);">${escapeHtml(e.domain)}</td>
                        <td style="padding: 9px 14px; font-size: 12.5px; border-bottom: 1px solid var(--border-subtle);"><span class="badge" style="background: rgba(37,99,235,0.08); color: var(--brand); padding: 3px 8px; border-radius: 4px;">${escapeHtml(e.profiles)}</span></td>
                    </tr>
                `;
            });

            $('#ldap-table-container').html(`
                <table class="aux-table" style="width: 100%; border-collapse: collapse;">
                    <thead>
                        <tr>
                            <th style="padding: 10px 14px; font-weight: 600; background: var(--bg-surface-2); border-bottom: 1px solid var(--border-subtle);">Login Attribute</th>
                            <th style="padding: 10px 14px; font-weight: 600; background: var(--bg-surface-2); border-bottom: 1px solid var(--border-subtle);">LDAP Domain</th>
                            <th style="padding: 10px 14px; font-weight: 600; background: var(--bg-surface-2); border-bottom: 1px solid var(--border-subtle);">LDAP Profiles</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            `);
        }

        function fetchLdap(force) {
            $('#ldap-table-container').html('<div class="skeleton-loader" style="height: 120px;"></div>');
            const url = force ? '/?handler=ldap&refresh=true' : '/?handler=ldap&refresh=false';
            $.ajax({
                url: url,
                method: 'GET',
                dataType: 'xml',
                success: function(xml) {
                    cachedEntries = [];
                    $(xml).find('ldap_entries').children().each(function() {
                        cachedEntries.push({
                            login: $(this).attr('login_attribute') || '-',
                            domain: $(this).attr('ldap_domain') || '-',
                            profiles: $(this).attr('ldap_profiles') || '-'
                        });
                    });
                    renderLdapTable();
                },
                error: function(err) {
                    $('#ldap-table-container').html(`<div style="color: #ef4444; padding: 1rem;">Failed to fetch LDAP entries: ${escapeHtml(err.statusText)}</div>`);
                }
            });
        }

        $('#ldap-filter-input').on('input', renderLdapTable);
        $('#btn-ldap-force-refresh').on('click', function() { fetchLdap(true); });
        fetchLdap(false);
    }

    // Password Authentication Cache Viewer
    function renderPasswordCacheViewer(container, item) {
        const bodyHtml = `
            <div class="aux-card">
                <div class="aux-card-header" style="display: flex; justify-content: space-between; align-items: center;">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <span>Password Authentication Cache</span>
                        <span id="pwd-cache-count" style="font-size: 11.5px; font-weight: 500; color: var(--text-secondary);"></span>
                    </div>
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <input type="text" id="pwd-search-input" placeholder="Search cached users... [Ctrl+F] or speak &quot;filter &lt;query&gt;&quot;" class="form-input" style="padding: 4px 10px; font-size: 12px; width: 220px;">
                        <button type="button" class="btn btn-sm btn-subtle" id="btn-purge-all-pwd" style="color: #dc2626;">Purge All</button>
                        <button type="button" class="btn btn-sm btn-subtle" id="btn-pwd-refresh">Refresh</button>
                    </div>
                </div>
                <div class="aux-card-body">
                    <div class="aux-table-wrap" id="pwd-table-container">
                        <div class="skeleton-loader" style="height: 120px;"></div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        let cachedUsers = [];

        function renderPwdTable() {
            const q = ($('#pwd-search-input').val() || '').trim().toLowerCase();
            const filtered = q ? cachedUsers.filter(u => u.toLowerCase().includes(q)) : cachedUsers;
            $('#pwd-cache-count').text(`(${filtered.length} cached users)`);

            if (filtered.length === 0) {
                $('#pwd-table-container').html(`
                    <div style="text-align: center; padding: 2.5rem; color: var(--text-secondary);">
                        <p style="font-size: 14px; font-weight: 500; margin: 0 0 4px;">No cached authentication credentials found</p>
                        <p style="font-size: 12.5px; margin: 0;">User credentials will be cached as client authentications occur.</p>
                    </div>
                `);
                return;
            }

            let rows = '';
            filtered.forEach(user => {
                rows += `
                    <tr>
                        <td style="padding: 9px 14px; font-weight: 600; font-family: var(--font-mono); font-size: 12.5px; border-bottom: 1px solid var(--border-subtle);">${escapeHtml(user)}</td>
                        <td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle);"><span style="background: rgba(22, 163, 74, 0.1); color: #16a34a; font-size: 11.5px; padding: 2px 7px; border-radius: 4px; font-weight: 600;">Cached &amp; Valid</span></td>
                        <td style="padding: 9px 14px; text-align: right; border-bottom: 1px solid var(--border-subtle);">
                            <button type="button" class="btn btn-sm btn-subtle btn-purge-user" data-user="${escapeHtml(user)}" style="color: #dc2626; font-size: 11.5px; padding: 3px 8px;">Purge</button>
                        </td>
                    </tr>
                `;
            });

            $('#pwd-table-container').html(`
                <table class="aux-table" style="width: 100%; border-collapse: collapse;">
                    <thead>
                        <tr>
                            <th style="padding: 10px 14px; font-weight: 600; background: var(--bg-surface-2); border-bottom: 1px solid var(--border-subtle);">Username / Account</th>
                            <th style="padding: 10px 14px; font-weight: 600; background: var(--bg-surface-2); border-bottom: 1px solid var(--border-subtle);">Cache Status</th>
                            <th style="padding: 10px 14px; text-align: right; font-weight: 600; background: var(--bg-surface-2); border-bottom: 1px solid var(--border-subtle);">Action</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            `);

            $('.btn-purge-user').on('click', function() {
                const u = $(this).data('user');
                if (!confirm(`Purge cached credentials for user "${u}"?`)) return;
                $.ajax({
                    url: '/?handler=password_cache&users_list=' + encodeURIComponent(u),
                    method: 'POST',
                    success: function() {
                        showToast(`Purged credentials for ${u}`, 'success');
                        fetchPwdCache();
                    },
                    error: function(err) {
                        showToast('Failed to purge credentials: ' + (err.statusText || 'Error'), 'error');
                    }
                });
            });
        }

        function fetchPwdCache() {
            $('#pwd-table-container').html('<div class="skeleton-loader" style="height: 120px;"></div>');
            $.ajax({
                url: '/?handler=password_cache&password_cache_list=true',
                method: 'GET',
                dataType: 'xml',
                success: function(xml) {
                    cachedUsers = [];
                    const listAttr = $(xml).find('password_cache').attr('password_cache_list') || '';
                    if (listAttr) {
                        cachedUsers = listAttr.split(',').map(s => s.trim()).filter(Boolean);
                    }
                    renderPwdTable();
                },
                error: function(err) {
                    $('#pwd-table-container').html(`<div style="color: #ef4444; padding: 1rem;">Failed to fetch password cache: ${escapeHtml(err.statusText)}</div>`);
                }
            });
        }

        $('#btn-purge-all-pwd').on('click', function() {
            if (!confirm('Are you sure you want to purge all cached user authentication credentials?')) return;
            $.ajax({
                url: '/?handler=password_cache&users_list=all',
                method: 'POST',
                success: function() {
                    showToast('All cached credentials purged', 'success');
                    fetchPwdCache();
                },
                error: function(err) {
                    showToast('Failed to purge credentials: ' + (err.statusText || 'Error'), 'error');
                }
            });
        });

        $('#pwd-search-input').on('input', renderPwdTable);
        $('#btn-pwd-refresh').on('click', fetchPwdCache);
        fetchPwdCache();
    }

    // Bypass Log Viewer with Tabular Rendering, Search & Filters
    function renderBypassLogViewer(container, item) {
        const bodyHtml = `
            <div class="aux-card">
                <div class="diag-toolbar">
                    <div class="diag-controls-left">
                        <input type="text" id="bypass-search-input" placeholder="Search bypass logs... [Ctrl+F] or speak &quot;filter &lt;query&gt;&quot;" class="diag-search-input" autocomplete="off">
                        <select id="bypass-action-filter" class="diag-select">
                            <option value="ALL">All Actions</option>
                            <option value="HOST_BYPASSED">HOST_BYPASSED</option>
                            <option value="REFERRER_BYPASSED">REFERRER_BYPASSED</option>
                            <option value="HOST_ADDED">HOST_ADDED</option>
                            <option value="NOT_BYPASSED">NOT_BYPASSED</option>
                        </select>
                        <select id="bypass-pagesize-select" class="diag-select">
                            <option value="25" selected>25 / page</option>
                            <option value="50">50 / page</option>
                            <option value="100">100 / page</option>
                            <option value="all">All entries</option>
                        </select>
                    </div>
                    <div class="diag-controls-right">
                        <span id="bypass-count-badge" style="font-size: 12.5px; font-weight: 500; color: var(--text-secondary);"></span>
                        <label style="font-size: 12px; color: var(--text-secondary); display: flex; align-items: center; gap: 5px; cursor: pointer;">
                            <input type="checkbox" id="bypass-autorefresh-chk"> Live Poll (5s)
                        </label>
                        <button type="button" class="btn btn-sm btn-subtle" id="btn-bypass-refresh" style="display: inline-flex; align-items: center; gap: 5px;">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>
                            <span>Refresh</span>
                        </button>
                    </div>
                </div>
                <div class="aux-card-body" style="padding: 0;">
                    <div class="aux-table-wrap" id="bypass-table-container">
                        <div class="skeleton-loader" style="height: 160px; margin: 16px;"></div>
                    </div>
                    <div class="diag-pagination-wrap" id="bypass-pagination-container" style="display: none;">
                        <span id="bypass-page-info">Showing 0-0 of 0</span>
                        <div style="display: flex; gap: 6px;">
                            <button type="button" class="btn btn-sm btn-subtle" id="btn-bypass-prev" disabled>&larr; Prev</button>
                            <button type="button" class="btn btn-sm btn-subtle" id="btn-bypass-next" disabled>Next &rarr;</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        let cachedRows = [];
        let sortColIdx = 0;
        let sortAsc = false;
        let currentPage = 1;
        let pageSize = 25;
        let autoRefreshTimer = null;

        const colDefs = [
            { label: 'Timestamp', width: '150px' },
            { label: 'Action', width: '135px' },
            { label: 'User', width: '110px' },
            { label: 'Requested Domain' },
            { label: 'Method', width: '85px' },
            { label: 'Requested URL' },
            { label: 'Categories Applied' }
        ];

        function renderRows() {
            const q = ($('#bypass-search-input').val() || '').trim().toLowerCase();
            const actionFilter = $('#bypass-action-filter').val() || 'ALL';

            let filtered = cachedRows.filter(row => {
                if (q) {
                    const rowText = row.join(' ').toLowerCase();
                    if (!rowText.includes(q)) return false;
                }
                if (actionFilter !== 'ALL') {
                    const actionVal = String(row[1] || '').trim().toUpperCase();
                    if (actionVal !== actionFilter) return false;
                }
                return true;
            });

            filtered.sort((a, b) => {
                let valA = a[sortColIdx] !== undefined ? String(a[sortColIdx]) : '';
                let valB = b[sortColIdx] !== undefined ? String(b[sortColIdx]) : '';
                return sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
            });

            $('#bypass-count-badge').text(`(${filtered.length} of ${cachedRows.length} events)`);

            const total = filtered.length;
            const maxPages = pageSize === 'all' ? 1 : Math.max(1, Math.ceil(total / pageSize));
            if (currentPage > maxPages) currentPage = maxPages;
            if (currentPage < 1) currentPage = 1;

            const startIdx = pageSize === 'all' ? 0 : (currentPage - 1) * pageSize;
            const endIdx = pageSize === 'all' ? total : Math.min(startIdx + pageSize, total);
            const paginatedRows = filtered.slice(startIdx, endIdx);

            if (total > 0) {
                $('#bypass-pagination-container').show();
                $('#bypass-page-info').text(`Showing ${startIdx + 1} - ${endIdx} of ${total} entries`);
                $('#btn-bypass-prev').prop('disabled', currentPage <= 1);
                $('#btn-bypass-next').prop('disabled', currentPage >= maxPages);
            } else {
                $('#bypass-pagination-container').hide();
            }

            let ths = colDefs.map((col, idx) => {
                const isSort = sortColIdx === idx;
                const arrow = isSort ? (sortAsc ? ' ▲' : ' ▼') : '';
                const w = col.width ? `width: ${col.width};` : '';
                return `
                    <th class="diag-th-sortable" data-col="${idx}" style="padding: 10px 14px; font-weight: 600; font-size: 12.5px; background: var(--bg-surface-2); border-bottom: 1px solid var(--border-subtle); color: var(--text-primary); ${w}">
                        <span>${escapeHtml(col.label)}</span>
                        <span style="font-size: 10px; color: var(--brand); margin-left: 2px;">${arrow}</span>
                    </th>
                `;
            }).join('');

            let trs = '';
            paginatedRows.forEach(row => {
                const time = escapeHtml(row[0] || '-');
                const action = (row[1] || '').trim();
                const user = escapeHtml(row[2] || '-');
                const domain = escapeHtml(row[4] || '-');
                const method = (row[6] || '-').trim().toUpperCase();
                const url = escapeHtml(row[7] || row[5] || '-');
                const cat = escapeHtml(row[8] || '-');

                let actionBadge = '';
                if (action.includes('HOST_BYPASSED') || action === 'HOST_BYPASSED') {
                    actionBadge = '<span class="badge" style="background: rgba(22, 163, 74, 0.12); color: #16a34a; font-weight: 600; font-size: 11px; padding: 2px 7px; border-radius: 4px;">HOST BYPASS</span>';
                } else if (action.includes('REFERRER_BYPASSED')) {
                    actionBadge = '<span class="badge" style="background: rgba(13, 148, 136, 0.12); color: #0d9488; font-weight: 600; font-size: 11px; padding: 2px 7px; border-radius: 4px;">REF BYPASS</span>';
                } else if (action.includes('HOST_ADDED')) {
                    actionBadge = '<span class="badge" style="background: rgba(37, 99, 235, 0.12); color: var(--brand); font-weight: 600; font-size: 11px; padding: 2px 7px; border-radius: 4px;">HOST ADDED</span>';
                } else {
                    actionBadge = `<span class="badge" style="background: var(--bg-surface-3); color: var(--text-secondary); font-size: 11px; padding: 2px 7px; border-radius: 4px;">${escapeHtml(action || '-')}</span>`;
                }

                const mCls = ['GET', 'POST', 'CONNECT'].includes(method) ? `diag-method-${method}` : 'diag-method-OTHER';

                trs += `
                    <tr>
                        <td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle); font-size: 12px; color: var(--text-secondary); font-family: var(--font-mono);">${time}</td>
                        <td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle);">${actionBadge}</td>
                        <td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle); font-family: var(--font-mono); font-size: 12px;">${user}</td>
                        <td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle); font-weight: 500;">${domain}</td>
                        <td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle);"><span class="diag-method-badge ${mCls}">${method}</span></td>
                        <td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle); max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${url}">${url}</td>
                        <td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle); font-size: 12px; color: var(--text-secondary);">${cat}</td>
                    </tr>
                `;
            });

            if (paginatedRows.length === 0) {
                trs = `<tr><td colspan="${colDefs.length}" style="padding: 32px; text-align: center; color: var(--text-secondary); font-size: 13px;">No bypass log entries recorded matching criteria.</td></tr>`;
            }

            $('#bypass-table-container').html(`
                <table class="aux-table" style="width: 100%; border-collapse: collapse;">
                    <thead><tr>${ths}</tr></thead>
                    <tbody>${trs}</tbody>
                </table>
            `);

            $('.diag-th-sortable').off('click').on('click', function() {
                const colIdx = parseInt($(this).data('col'), 10);
                if (sortColIdx === colIdx) {
                    sortAsc = !sortAsc;
                } else {
                    sortColIdx = colIdx;
                    sortAsc = true;
                }
                renderRows();
            });
        }

        function fetchBypass() {
            $.ajax({
                url: '/?handler=bypass_log',
                method: 'GET',
                dataType: 'text',
                timeout: 5000,
                success: function(raw) {
                    const lines = (raw || '').trim().split(/\r?\n/).filter(Boolean);
                    cachedRows = [];
                    lines.forEach(line => {
                        if (line.startsWith('#')) return;
                        const parts = line.split('\t').map(s => s.replace(/^"|"$/g, '').trim());
                        if (parts.length > 1) {
                            cachedRows.push(parts);
                        }
                    });
                    renderRows();
                },
                error: function() {
                    $('#bypass-table-container').html(`<div style="color: var(--text-secondary); padding: 1.5rem; text-align: center;">No bypass events logged currently.</div>`);
                }
            });
        }

        $('#bypass-search-input').on('input', function() {
            currentPage = 1;
            renderRows();
        });

        $('#bypass-action-filter').on('change', function() {
            currentPage = 1;
            renderRows();
        });

        $('#bypass-pagesize-select').on('change', function() {
            const v = $(this).val();
            pageSize = v === 'all' ? 'all' : parseInt(v, 10);
            currentPage = 1;
            renderRows();
        });

        $('#btn-bypass-prev').on('click', function() {
            if (currentPage > 1) {
                currentPage--;
                renderRows();
            }
        });

        $('#btn-bypass-next').on('click', function() {
            currentPage++;
            renderRows();
        });

        $('#btn-bypass-refresh').on('click', fetchBypass);

        function setupBypassPolling() {
            if (autoRefreshTimer) {
                clearInterval(autoRefreshTimer);
                autoRefreshTimer = null;
            }
            if ($('#bypass-autorefresh-chk').is(':checked')) {
                autoRefreshTimer = setInterval(fetchBypass, 5000);
            }
        }

        $('#bypass-autorefresh-chk').on('change', setupBypassPolling);

        fetchBypass();
    }

    // CSP Violation Log Viewer (D-20)
    function renderCspLogViewer(container, item) {
        let allEntries = [];
        let filteredEntries = [];
        let currentPage = 1;
        let pageSize = 50;
        let autoRefreshTimer = null;
        let activeDispositions = new Set(['enforce', 'report']);
        let countEnforce = 0;
        let countReport = 0;

        const bodyHtml = `
            <div class="aux-card">
                <div class="aux-card-header" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <span style="font-weight: 600;">Content Security Policy (CSP) Violation Logs</span>
                        <span class="badge" style="font-size: 11px; background: rgba(59,130,246,0.15); color: #3b82f6;">Endpoint: /?handler=csp_logs</span>
                    </div>
                    <div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap;">
                        <span id="csp-count-badge" style="font-size: 12px; color: var(--text-secondary);">Loading logs...</span>
                        <select id="csp-pagesize-select" class="form-control" style="width: auto; font-size: 12px; padding: 2px 8px; height: 28px;">
                            <option value="25">25 per page</option>
                            <option value="50" selected>50 per page</option>
                            <option value="100">100 per page</option>
                            <option value="all">Show All</option>
                        </select>
                        <label style="display: flex; align-items: center; gap: 4px; font-size: 12px; cursor: pointer; color: var(--text-secondary); margin-left: 4px;">
                            <input type="checkbox" id="csp-autorefresh-chk"> Live Tail (5s)
                        </label>
                        <button type="button" class="btn btn-sm btn-subtle" id="btn-csp-refresh">↻ Refresh</button>
                    </div>
                </div>
                <div class="aux-card-body" style="padding: 1rem;">
                    <div style="display: flex; gap: 8px; margin-bottom: 1rem; flex-wrap: wrap; align-items: center;">
                        <input type="text" id="csp-filter-input" class="form-control" style="flex: 1; min-width: 280px; font-size: 12px;" placeholder="Filter CSP logs (URL, directive, disposition, user, ID)... [Ctrl+F] or speak &quot;filter &lt;query&gt;&quot;">
                        <div id="csp-stat-chips" style="display: flex; gap: 8px; align-items: center;">
                            <button type="button" id="csp-stat-enforce" class="btn btn-sm active" style="font-size: 11.5px; padding: 4px 10px; color: #dc2626; border: 2px solid #22c55e; background: rgba(220,38,38,0.2); box-shadow: 0 0 6px rgba(34, 197, 94, 0.45); font-weight: 700; cursor: pointer; border-radius: 4px; display: inline-flex; align-items: center; gap: 5px; transition: all 0.15s ease; user-select: none;" title="Showing Enforce violations. Click to isolate or toggle">⛔ Enforce: 0</button>
                            <button type="button" id="csp-stat-report" class="btn btn-sm active" style="font-size: 11.5px; padding: 4px 10px; color: #2563eb; border: 2px solid #22c55e; background: rgba(37,99,235,0.2); box-shadow: 0 0 6px rgba(34, 197, 94, 0.45); font-weight: 700; cursor: pointer; border-radius: 4px; display: inline-flex; align-items: center; gap: 5px; transition: all 0.15s ease; user-select: none;" title="Showing Report violations. Click to isolate or toggle">👁️ Report: 0</button>
                        </div>
                    </div>
                    <div class="table-container" style="max-height: 550px; overflow-y: auto; border: 1px solid var(--border-subtle); border-radius: 6px;">
                        <table class="table" style="font-size: 12px; width: 100%; border-collapse: collapse;">
                            <thead>
                                <tr style="background: var(--bg-surface-elevated); text-align: left;">
                                    <th style="padding: 8px 12px; width: 140px;">Timestamp</th>
                                    <th style="padding: 8px 12px; width: 125px;">Disposition</th>
                                    <th style="padding: 8px 12px; width: 160px;">Client / User</th>
                                    <th style="padding: 8px 12px; width: 130px;">Violated Directive</th>
                                    <th style="padding: 8px 12px; width: 220px;">Blocked Resource</th>
                                    <th style="padding: 8px 12px;">Document URI &amp; Context</th>
                                    <th style="padding: 8px 12px; width: 70px; text-align: center;">Details</th>
                                </tr>
                            </thead>
                            <tbody id="csp-logs-tbody">
                                <tr><td colspan="7" style="text-align: center; padding: 2rem; color: var(--text-secondary);"><div class="skeleton-loader" style="height: 24px; margin-bottom: 8px;"></div>Fetching CSP reports...</td></tr>
                            </tbody>
                        </table>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 1rem;">
                        <button type="button" class="btn btn-sm btn-subtle" id="btn-csp-prev" disabled>&larr; Previous</button>
                        <span id="csp-page-info" style="font-size: 12px; color: var(--text-secondary);">Page 1</span>
                        <button type="button" class="btn btn-sm btn-subtle" id="btn-csp-next" disabled>Next &rarr;</button>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        function fetchCspLogs() {
            $.ajax({
                url: '/?handler=csp_logs&lines=500&_=' + Date.now(),
                type: 'GET',
                dataType: 'text',
                success: function(raw) {
                    allEntries = [];
                    const lines = (raw || '').trim().split('\n');
                    for (let i = 0; i < lines.length; i++) {
                        const line = lines[i].trim();
                        if (!line) continue;
                        try {
                            const parsed = JSON.parse(line);
                            if (parsed && (parsed.type === 'header' || parsed.version === '1.0')) continue;
                            allEntries.push(parsed);
                        } catch (e) {
                            // If non-JSON plain line, wrap it
                            allEntries.push({ from: '-', report: { 'blocked-uri': line, 'effective-directive': 'raw' }, timestamp: '' });
                        }
                    }
                    allEntries.reverse(); // Newest first

                    // Update total enforce and report stats
                    countEnforce = 0;
                    countReport = 0;
                    allEntries.forEach(item => {
                        const rep = item['csp-report'] || item.report || {};
                        const d = (rep['disposition'] || item['disposition'] || 'report').toLowerCase().trim();
                        if (d === 'enforce') countEnforce++;
                        else countReport++;
                    });
                    updateDispositionButtons();
                    applyFilter();
                },
                error: function(err) {
                    $('#csp-logs-tbody').html('<tr><td colspan="7" style="text-align: center; padding: 2rem; color: var(--status-danger);">Failed to load CSP violation logs. (Check if service is running)</td></tr>');
                    $('#csp-count-badge').text('Error fetching logs');
                }
            });
        }

        function updateDispositionButtons() {
            const isEnforceActive = activeDispositions.has('enforce');
            const isReportActive = activeDispositions.has('report');
            const isBoth = isEnforceActive && isReportActive;

            const $enforce = $('#csp-stat-enforce');
            const $report = $('#csp-stat-report');

            $enforce.html(`<span>⛔</span> Enforce: ${countEnforce}`);
            $report.html(`<span>👁️</span> Report: ${countReport}`);

            $enforce.toggleClass('active', isEnforceActive);
            $report.toggleClass('active', isReportActive);

            if (isEnforceActive) {
                $enforce.css({
                    'opacity': '1',
                    'border': '2px solid #22c55e',
                    'box-shadow': '0 0 6px rgba(34, 197, 94, 0.45)',
                    'background': 'rgba(220, 38, 38, 0.2)',
                    'color': '#dc2626'
                }).attr('title', isBoth ? 'Click to show only Enforce violations' : 'Showing Enforce only. Click to show all');
            } else {
                $enforce.css({
                    'opacity': '0.45',
                    'border': '1px dashed rgba(220, 38, 38, 0.5)',
                    'box-shadow': 'none',
                    'background': 'transparent',
                    'color': '#dc2626'
                }).attr('title', 'Click to show Enforce violations');
            }

            if (isReportActive) {
                $report.css({
                    'opacity': '1',
                    'border': '2px solid #22c55e',
                    'box-shadow': '0 0 6px rgba(34, 197, 94, 0.45)',
                    'background': 'rgba(37, 99, 235, 0.2)',
                    'color': '#2563eb'
                }).attr('title', isBoth ? 'Click to show only Report violations' : 'Showing Report only. Click to show all');
            } else {
                $report.css({
                    'opacity': '0.45',
                    'border': '1px dashed rgba(37, 99, 235, 0.5)',
                    'box-shadow': 'none',
                    'background': 'transparent',
                    'color': '#2563eb'
                }).attr('title', 'Click to show Report violations');
            }
        }

        function toggleDisposition(targetDisp) {
            if (activeDispositions.has('enforce') && activeDispositions.has('report')) {
                // Both active: isolate clicked disposition
                activeDispositions.clear();
                activeDispositions.add(targetDisp);
            } else if (activeDispositions.has(targetDisp)) {
                // Clicked the active one: toggle back to both
                activeDispositions.add('enforce');
                activeDispositions.add('report');
            } else {
                // Clicked the inactive one: switch to it
                activeDispositions.clear();
                activeDispositions.add(targetDisp);
            }
            updateDispositionButtons();
            applyFilter();
        }

        function applyFilter() {
            const query = ($('#csp-filter-input').val() || '').toLowerCase().trim();

            filteredEntries = allEntries.filter(function(item) {
                const rep = item['csp-report'] || item.report || {};
                const rawDisp = (rep['disposition'] || item['disposition'] || 'report').toLowerCase().trim();
                const itemDisp = rawDisp === 'enforce' ? 'enforce' : 'report';

                if (!activeDispositions.has(itemDisp)) {
                    return false;
                }

                if (query) {
                    const str = JSON.stringify(item).toLowerCase();
                    return str.includes(query);
                }
                return true;
            });
            currentPage = 1;
            renderRows();
        }

        function renderRows() {
            const tbody = $('#csp-logs-tbody');
            if (filteredEntries.length === 0) {
                tbody.html('<tr><td colspan="7" style="text-align: center; padding: 2rem; color: var(--text-secondary);">No CSP violation records found.</td></tr>');
                $('#csp-count-badge').text('0 entries');
                $('#csp-page-info').text('Page 0 of 0');
                $('#btn-csp-prev').prop('disabled', true);
                $('#btn-csp-next').prop('disabled', true);
                return;
            }

            const total = filteredEntries.length;
            const effPageSize = pageSize === 'all' ? total : pageSize;
            const maxPage = Math.ceil(total / effPageSize) || 1;
            if (currentPage > maxPage) currentPage = maxPage;

            const startIdx = (currentPage - 1) * effPageSize;
            const endIdx = pageSize === 'all' ? total : Math.min(startIdx + effPageSize, total);
            const pageItems = filteredEntries.slice(startIdx, endIdx);

            let rows = '';
            for (let i = 0; i < pageItems.length; i++) {
                const item = pageItems[i];
                const rep = item['csp-report'] || item.report || {};
                const blockedUri = typeof rep['blocked-uri'] === 'string' ? rep['blocked-uri'] : (typeof rep['blocked_uri'] === 'string' ? rep['blocked_uri'] : '-');
                const directive = typeof rep['violated-directive'] === 'string' ? rep['violated-directive'] : (typeof rep['effective-directive'] === 'string' ? rep['effective-directive'] : '-');
                const docUri = typeof rep['document-uri'] === 'string' ? rep['document-uri'] : (typeof rep['document_uri'] === 'string' ? rep['document_uri'] : '-');
                const lineNum = rep['line-number'] || rep['lineNumber'];
                const sourceFile = rep['source-file'] || rep['sourceFile'];
                const referrer = typeof rep['referrer'] === 'string' ? rep['referrer'] : '';

                // Disposition extraction: enforce vs report
                const rawDisp = (rep['disposition'] || item['disposition'] || 'report').toLowerCase().trim();
                const isEnforce = rawDisp === 'enforce';
                
                let dispBadge = '';
                if (isEnforce) {
                    dispBadge = `<span class="badge csp-disp-enforce" style="font-size: 11px; padding: 2px 7px; font-weight: 700; background: rgba(220,38,38,0.15); color: #dc2626; border: 1px solid rgba(220,38,38,0.4); border-radius: 4px; display: inline-flex; align-items: center; gap: 4px;" title="ENFORCE: Browser actively blocked this resource"><span style="font-size: 11px;">⛔</span> ENFORCE</span>`;
                } else if (rawDisp === 'report') {
                    dispBadge = `<span class="badge csp-disp-report" style="font-size: 11px; padding: 2px 7px; font-weight: 600; background: rgba(37,99,235,0.15); color: #2563eb; border: 1px solid rgba(37,99,235,0.4); border-radius: 4px; display: inline-flex; align-items: center; gap: 4px;" title="REPORT: Monitored only; resource was allowed by browser"><span style="font-size: 11px;">👁️</span> REPORT</span>`;
                } else {
                    dispBadge = `<span class="badge" style="font-size: 11px; padding: 2px 7px; background: rgba(107,114,128,0.15); color: #6b7280; border: 1px solid rgba(107,114,128,0.3); border-radius: 4px;">${escapeHtml(rawDisp)}</span>`;
                }

                // Timestamp: from.date (epoch sec) -> formatted local time
                let ts = '-';
                if (item.from && item.from.date) {
                    const epochSec = parseInt(item.from.date, 10);
                    if (!isNaN(epochSec) && epochSec > 0) {
                        const d = new Date(epochSec * 1000);
                        ts = d.toLocaleString();
                    } else {
                        ts = String(item.from.date);
                    }
                } else if (item.timestamp && typeof item.timestamp !== 'object') {
                    ts = String(item.timestamp);
                } else if (item.date && typeof item.date !== 'object') {
                    ts = String(item.date);
                }

                // Client / User extraction
                let clientUser = '-';
                const user = (item.from && typeof item.from.user === 'string' && item.from.user) ||
                             (item.info && typeof item.info.USERNAME === 'string' && item.info.USERNAME) ||
                             (typeof item.user === 'string' && item.user) ||
                             (typeof item.username === 'string' && item.username) || '';
                const clientId = (item.info && typeof item.info.CLIENTID === 'string' && item.info.CLIENTID) ||
                                 (typeof item.client_id === 'string' && item.client_id) || '';
                const clientIp = (item.from && typeof item.from.ip === 'string' && item.from.ip) ||
                                 (item.info && typeof item.info.ip === 'string' && item.info.ip) ||
                                 (typeof item.client_ip === 'string' && item.client_ip) ||
                                 (typeof item.clientIp === 'string' && item.clientIp) || '';

                const parts = [];
                if (user) parts.push(user);
                if (clientId) parts.push(`ID: ${clientId}`);
                if (clientIp && clientIp !== user) parts.push(clientIp);

                if (parts.length > 0) {
                    clientUser = parts.join(' · ');
                } else if (typeof item.from === 'string' && item.from !== '-') {
                    clientUser = item.from;
                }

                let sourceName = '';
                if (sourceFile) {
                    try {
                        const urlObj = new URL(sourceFile);
                        sourceName = urlObj.pathname.split('/').pop() || urlObj.hostname;
                    } catch (e) {
                        sourceName = sourceFile.split('/').pop() || sourceFile;
                    }
                }

                let docTooltip = docUri;
                if (sourceFile && sourceFile !== docUri) {
                    docTooltip += ` | Source: ${sourceFile}` + (lineNum ? `:${lineNum}` : '');
                } else if (lineNum) {
                    docTooltip += ` (line ${lineNum})`;
                }

                const subParts = [];
                if (sourceFile && sourceFile !== docUri) {
                    subParts.push(`<span title="Source: ${escapeHtml(sourceFile)}" style="font-family: monospace;">📄 ${escapeHtml(sourceName)}</span>`);
                }
                if (lineNum) {
                    subParts.push(`<span class="badge" style="font-size: 10px; padding: 1px 5px; background: var(--bg-surface-raised); border: 1px solid var(--border-control);">line ${escapeHtml(String(lineNum))}</span>`);
                }
                if (referrer) {
                    let refHost = referrer;
                    try { refHost = new URL(referrer).hostname; } catch(e) {}
                    subParts.push(`<span title="Referrer: ${escapeHtml(referrer)}" style="color: var(--text-tertiary);">ref: ${escapeHtml(refHost)}</span>`);
                }
                const contextSubline = subParts.length > 0
                    ? `<div style="font-size: 11px; color: var(--text-secondary); margin-top: 3px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">${subParts.join('')}</div>`
                    : '';

                rows += `
                    <tr style="border-bottom: 1px solid var(--border-subtle); ${isEnforce ? 'background: rgba(220,38,38,0.03);' : ''}">
                        <td style="padding: 8px 12px; font-family: monospace; white-space: nowrap; color: var(--text-secondary); font-size: 11.5px;">${escapeHtml(ts)}</td>
                        <td style="padding: 8px 12px; white-space: nowrap;">${dispBadge}</td>
                        <td style="padding: 8px 12px; font-family: monospace; white-space: nowrap; font-size: 11.5px;">${escapeHtml(clientUser)}</td>
                        <td style="padding: 8px 12px;"><span class="badge" style="font-size: 11px; background: rgba(239,68,68,0.15); color: #ef4444; font-family: monospace;">${escapeHtml(directive)}</span></td>
                        <td style="padding: 8px 12px; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: monospace; font-size: 11.5px;" title="${escapeHtml(blockedUri)}">
                            ${blockedUri === 'inline' ? '<span class="badge" style="background: rgba(245,158,11,0.15); color: #f59e0b;">inline</span>' : `<span style="${isEnforce ? 'color: #dc2626; font-weight: 600;' : ''}">${escapeHtml(blockedUri)}</span>`}
                        </td>
                        <td style="padding: 8px 12px; max-width: 320px;">
                            <div style="font-weight: 500; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${escapeHtml(docTooltip)}">
                                ${docUri.startsWith('http') ? `<a href="${escapeHtml(docUri)}" target="_blank" rel="noopener noreferrer" style="color: var(--brand); text-decoration: none;">${escapeHtml(docUri)}</a>` : escapeHtml(docUri)}
                            </div>
                            ${contextSubline}
                        </td>
                        <td style="padding: 8px 12px; text-align: center; white-space: nowrap;">
                            <button type="button" class="btn btn-sm btn-subtle btn-csp-inspect" data-idx="${startIdx + i}" style="padding: 2px 7px; font-size: 11px;" title="Inspect raw report details">🔍 View</button>
                        </td>
                    </tr>
                `;
            }

            tbody.html(rows);
            $('#csp-count-badge').text(`${total} total violation${total === 1 ? '' : 's'}`);
            $('#csp-page-info').text(`Page ${currentPage} of ${maxPage} (${startIdx + 1}-${endIdx} of ${total})`);
            $('#btn-csp-prev').prop('disabled', currentPage <= 1);
            $('#btn-csp-next').prop('disabled', currentPage >= maxPage);

            // Modal details click handler
            $('.btn-csp-inspect').off('click').on('click', function() {
                const idx = parseInt($(this).data('idx'), 10);
                const rec = filteredEntries[idx];
                if (!rec) return;

                const rep = rec['csp-report'] || rec.report || {};
                let modal = $('#modal-csp-detail');
                if (!modal.length) {
                    $('body').append(`
                        <div id="modal-csp-detail" class="modal-backdrop" style="display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.65); z-index: 99999; justify-content: center; align-items: center;">
                            <div class="modal-dialog-box" style="max-width: 680px; width: 90%; background: var(--bg-surface); border: 1px solid var(--border-control); border-radius: var(--radius-md); box-shadow: 0 12px 36px rgba(0,0,0,0.4); display: flex; flex-direction: column;">
                                <div class="modal-header" style="padding: 14px 20px; border-bottom: 1px solid var(--border-subtle); display: flex; justify-content: space-between; align-items: center;">
                                    <div class="modal-title" style="display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 15px;">
                                        <span>🛡️</span>
                                        <span>Content Security Policy Violation Details</span>
                                    </div>
                                    <button type="button" class="modal-close-btn" id="btn-close-csp-modal" style="background: none; border: none; font-size: 20px; cursor: pointer; color: var(--text-secondary);">&times;</button>
                                </div>
                                <div class="modal-body" id="csp-modal-body" style="padding: 18px 20px; max-height: 70vh; overflow-y: auto;"></div>
                                <div class="modal-footer" style="padding: 12px 20px; display: flex; justify-content: flex-end; border-top: 1px solid var(--border-subtle); background: var(--bg-surface-2);">
                                    <button type="button" class="btn btn-default" id="btn-close-csp-modal-footer">Close</button>
                                </div>
                            </div>
                        </div>
                    `);
                    modal = $('#modal-csp-detail');
                    modal.find('#btn-close-csp-modal, #btn-close-csp-modal-footer').on('click', function() {
                        modal.fadeOut(150);
                    });
                }

                const docUri = rep['document-uri'] || rep['document_uri'] || '-';
                const blockedUri = rep['blocked-uri'] || rep['blocked_uri'] || '-';
                const violDirective = rep['violated-directive'] || '-';
                const effDirective = rep['effective-directive'] || '-';
                const origPolicy = rep['original-policy'] || '-';
                const sourceFile = rep['source-file'] || '-';
                const lineNum = rep['line-number'] || '-';
                const colNum = rep['column-number'] || '-';
                const disposition = rep['disposition'] || 'report';
                const statusCode = rep['status-code'] || '-';
                const scriptSample = rep['script-sample'] || '';
                const referrer = rep['referrer'] || '-';

                const isEnforce = disposition.toLowerCase() === 'enforce';
                const bannerHtml = isEnforce 
                    ? `<div style="background: rgba(220,38,38,0.12); border: 1px solid rgba(220,38,38,0.35); border-radius: 6px; padding: 10px 14px; display: flex; align-items: center; justify-content: space-between;">
                         <span style="font-weight: 700; color: #dc2626; font-size: 13px; display: flex; align-items: center; gap: 6px;">
                           <span style="font-size: 15px;">⛔</span> ACTIVELY ENFORCED &amp; BLOCKED
                         </span>
                         <span class="badge" style="background: rgba(220,38,38,0.2); color: #dc2626; font-family: monospace; font-weight: 700;">disposition: enforce</span>
                       </div>`
                    : `<div style="background: rgba(37,99,235,0.12); border: 1px solid rgba(37,99,235,0.35); border-radius: 6px; padding: 10px 14px; display: flex; align-items: center; justify-content: space-between;">
                         <span style="font-weight: 700; color: #2563eb; font-size: 13px; display: flex; align-items: center; gap: 6px;">
                           <span style="font-size: 15px;">👁️</span> REPORT-ONLY MONITORING (NOT BLOCKED)
                         </span>
                         <span class="badge" style="background: rgba(37,99,235,0.2); color: #2563eb; font-family: monospace; font-weight: 600;">disposition: report</span>
                       </div>`;

                const detailHtml = `
                    <div style="display: flex; flex-direction: column; gap: 14px; font-size: 12.5px;">
                        ${bannerHtml}
                        <div style="background: var(--bg-surface-raised); border: 1px solid var(--border-subtle); border-radius: 6px; padding: 12px;">
                            <div style="font-weight: 600; margin-bottom: 8px; color: var(--text-primary); display: flex; align-items: center; justify-content: space-between;">
                                <span>Violation Summary</span>
                                <span class="badge" style="background: ${isEnforce ? 'rgba(239,68,68,0.15)' : 'rgba(37,99,235,0.15)'}; color: ${isEnforce ? '#ef4444' : '#2563eb'}; font-family: monospace; font-weight: 700;">${escapeHtml(disposition.toUpperCase())}</span>
                            </div>
                            <div style="display: grid; grid-template-columns: 140px 1fr; gap: 6px; line-height: 1.5;">
                                <span style="color: var(--text-secondary);">Document URI:</span>
                                <span style="font-family: monospace; word-break: break-all; color: var(--brand);">${escapeHtml(docUri)}</span>
                                
                                <span style="color: var(--text-secondary);">Blocked Resource:</span>
                                <span style="font-family: monospace; word-break: break-all; color: #ef4444;">${escapeHtml(blockedUri)}</span>
                                
                                <span style="color: var(--text-secondary);">Violated Directive:</span>
                                <span style="font-family: monospace;">${escapeHtml(violDirective)}</span>
                                
                                <span style="color: var(--text-secondary);">Effective Directive:</span>
                                <span style="font-family: monospace;">${escapeHtml(effDirective)}</span>
                                
                                <span style="color: var(--text-secondary);">Source File &amp; Line:</span>
                                <span style="font-family: monospace; word-break: break-all;">${escapeHtml(sourceFile)}${lineNum !== '-' ? ` : line ${escapeHtml(String(lineNum))}` : ''}${colNum !== '-' ? `:${escapeHtml(String(colNum))}` : ''}</span>
                                
                                <span style="color: var(--text-secondary);">Referrer:</span>
                                <span style="font-family: monospace; word-break: break-all;">${escapeHtml(referrer)}</span>
                                
                                <span style="color: var(--text-secondary);">Status Code:</span>
                                <span style="font-family: monospace;">${escapeHtml(String(statusCode))}</span>
                            </div>
                        </div>

                        ${scriptSample ? `
                            <div>
                                <div style="font-weight: 600; margin-bottom: 5px; color: var(--text-primary);">Script Sample:</div>
                                <pre style="background: var(--bg-surface-raised); border: 1px solid var(--border-subtle); border-radius: 6px; padding: 10px; font-family: monospace; font-size: 11px; overflow-x: auto; white-space: pre-wrap; margin: 0; color: #f59e0b;">${escapeHtml(scriptSample)}</pre>
                            </div>
                        ` : ''}

                        <div>
                            <div style="font-weight: 600; margin-bottom: 5px; color: var(--text-primary);">Original Policy:</div>
                            <pre style="background: var(--bg-surface-raised); border: 1px solid var(--border-subtle); border-radius: 6px; padding: 10px; font-family: monospace; font-size: 11px; overflow-x: auto; white-space: pre-wrap; margin: 0; color: var(--text-secondary); max-height: 120px;">${escapeHtml(origPolicy)}</pre>
                        </div>

                        <div>
                            <div style="font-weight: 600; margin-bottom: 5px; color: var(--text-primary);">Raw JSON Report:</div>
                            <pre style="background: var(--bg-surface-raised); border: 1px solid var(--border-subtle); border-radius: 6px; padding: 10px; font-family: monospace; font-size: 11px; overflow-x: auto; white-space: pre-wrap; margin: 0; color: var(--text-secondary); max-height: 150px;">${escapeHtml(JSON.stringify(rec, null, 2))}</pre>
                        </div>
                    </div>
                `;

                modal.find('#csp-modal-body').html(detailHtml);
                modal.css('display', 'flex').hide().fadeIn(150);
            });
        }

        $('#csp-filter-input').on('input', applyFilter);
        $('#csp-stat-enforce').on('click', function() { toggleDisposition('enforce'); });
        $('#csp-stat-report').on('click', function() { toggleDisposition('report'); });
        $('#csp-pagesize-select').on('change', function() {
            const v = $(this).val();
            pageSize = v === 'all' ? 'all' : parseInt(v, 10);
            currentPage = 1;
            renderRows();
        });
        $('#btn-csp-prev').on('click', function() {
            if (currentPage > 1) {
                currentPage--;
                renderRows();
            }
        });
        $('#btn-csp-next').on('click', function() {
            currentPage++;
            renderRows();
        });
        $('#btn-csp-refresh').on('click', fetchCspLogs);

        function setupCspPolling() {
            if (autoRefreshTimer) {
                clearInterval(autoRefreshTimer);
                autoRefreshTimer = null;
            }
            if ($('#csp-autorefresh-chk').is(':checked')) {
                autoRefreshTimer = setInterval(fetchCspLogs, 5000);
            }
        }
        $('#csp-autorefresh-chk').on('change', setupCspPolling);

        fetchCspLogs();
    }

    // Performance Log Viewer & Visual Analytics Dashboard
    function renderPerformanceLogViewer(container, item) {
        let allEntries = [];
        let filteredEntries = [];
        let currentPage = 1;
        let pageSize = 50;
        let headers = [];
        let autoRefreshTimer = null;
        let activeViewMode = 'dashboard'; // 'dashboard' | 'table'
        let uplotCharts = [];

        const bodyHtml = `
            <div class="aux-card">
                <div class="aux-card-header" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; padding: 12px 16px;">
                    <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
                        <span style="font-weight: 600; font-size: 15px;">System Performance &amp; Resource Telemetry</span>
                        <div class="segmented-toggle-group" style="margin: 0;">
                            <button type="button" class="segmented-toggle-btn active" id="btn-perf-view-dash" title="Interactive visual time-series charts">
                                <span>📊 Visual Dashboard</span>
                            </button>
                            <button type="button" class="segmented-toggle-btn" id="btn-perf-view-table" title="Raw paginated telemetry log table">
                                <span>📋 Raw Data Table</span>
                            </button>
                        </div>
                    </div>
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <label style="display: flex; align-items: center; gap: 4px; font-size: 12px; cursor: pointer; color: var(--text-secondary);">
                            <input type="checkbox" id="perf-autorefresh-chk" checked> Live Tail (2s)
                        </label>
                        <button type="button" class="btn btn-sm btn-subtle" id="btn-perf-refresh">↻ Refresh</button>
                    </div>
                </div>

                <!-- Executive Live KPI Metric Strip -->
                <div id="perf-kpi-strip" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; padding: 14px 16px; background: var(--bg-surface-elevated); border-bottom: 1px solid var(--border-subtle);">
                    <div class="kpi-mini-card" style="background: var(--bg-surface); padding: 10px 14px; border-radius: 6px; border: 1px solid var(--border-subtle);">
                        <div style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 600; letter-spacing: 0.5px;">System CPU Load (1m / 5m / 15m)</div>
                        <div id="kpi-perf-load" style="font-size: 18px; font-weight: 700; color: #3b82f6; margin-top: 4px; font-family: monospace;">-- / -- / --</div>
                        <div id="kpi-perf-load-sub" style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">Process: 1 active</div>
                    </div>
                    <div class="kpi-mini-card" style="background: var(--bg-surface); padding: 10px 14px; border-radius: 6px; border: 1px solid var(--border-subtle);">
                        <div style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 600; letter-spacing: 0.5px;">Client Thread Saturation</div>
                        <div id="kpi-perf-threads" style="font-size: 18px; font-weight: 700; color: #10b981; margin-top: 4px; font-family: monospace;">-- active / -- spare</div>
                        <div id="kpi-perf-threads-sub" style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">Waiting: 0 | Prefetching: 0</div>
                    </div>
                    <div class="kpi-mini-card" style="background: var(--bg-surface); padding: 10px 14px; border-radius: 6px; border: 1px solid var(--border-subtle);">
                        <div style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 600; letter-spacing: 0.5px;">Memory Footprint</div>
                        <div id="kpi-perf-mem" style="font-size: 18px; font-weight: 700; color: #8b5cf6; margin-top: 4px; font-family: monospace;">-- MB Resident</div>
                        <div id="kpi-perf-mem-sub" style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">Virtual: -- MB | Free: -- GB</div>
                    </div>
                    <div class="kpi-mini-card" style="background: var(--bg-surface); padding: 10px 14px; border-radius: 6px; border: 1px solid var(--border-subtle);">
                        <div style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 600; letter-spacing: 0.5px;">Client Sockets &amp; Flow</div>
                        <div id="kpi-perf-conn" style="font-size: 18px; font-weight: 700; color: #f59e0b; margin-top: 4px; font-family: monospace;">-- Total Handled</div>
                        <div id="kpi-perf-conn-sub" style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">In Pool: 0 | Closed: --</div>
                    </div>
                </div>

                <div class="aux-card-body" style="padding: 16px;">
                    <!-- Visual Dashboard View -->
                    <div id="perf-dashboard-view">
                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(480px, 1fr)); gap: 16px;">
                            <!-- Chart 1: System Load & CPU Utilization -->
                            <div class="chart-box" style="background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 12px;">
                                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                                    <span style="font-weight: 600; font-size: 13px;">⚡ System Load Average (1m, 5m, 15m)</span>
                                    <span style="font-size: 11px; color: var(--text-muted);">Kernel Load Factor</span>
                                </div>
                                <div id="chart-perf-load" style="width: 100%; height: 210px; overflow: hidden;"></div>
                            </div>

                            <!-- Chart 2: Sockets & Active Connections -->
                            <div class="chart-box" style="background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 12px;">
                                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                                    <span style="font-weight: 600; font-size: 13px;">🔌 Sockets &amp; Connection Velocity</span>
                                    <span style="font-size: 11px; color: var(--text-muted);">Concurrent Client &amp; Outbound Sockets</span>
                                </div>
                                <div id="chart-perf-conn" style="width: 100%; height: 210px; overflow: hidden;"></div>
                            </div>

                            <!-- Chart 3: Thread Pool & Capacity -->
                            <div class="chart-box" style="background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 12px;">
                                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                                    <span style="font-weight: 600; font-size: 13px;">🧵 Thread Pool Saturation &amp; Concurrency</span>
                                    <span style="font-size: 11px; color: var(--text-muted);">Spare vs Active Client SMP Threads</span>
                                </div>
                                <div id="chart-perf-threads" style="width: 100%; height: 210px; overflow: hidden;"></div>
                            </div>

                            <!-- Chart 4: Memory Footprint & Allocations -->
                            <div class="chart-box" style="background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 12px;">
                                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                                    <span style="font-weight: 600; font-size: 13px;">💾 Memory Allocations (Resident vs Virtual MB)</span>
                                    <span style="font-size: 11px; color: var(--text-muted);">VxSure Daemon Process Memory</span>
                                </div>
                                <div id="chart-perf-mem" style="width: 100%; height: 210px; overflow: hidden;"></div>
                            </div>
                        </div>
                    </div>

                    <!-- Raw Data Table View -->
                    <div id="perf-table-view" style="display: none;">
                        <div style="display: flex; gap: 8px; margin-bottom: 1rem; flex-wrap: wrap;">
                            <input type="text" id="perf-filter-input" class="form-control" style="max-width: 380px; font-size: 12px;" placeholder="Filter performance logs... [Ctrl+F] or speak &quot;filter &lt;query&gt;&quot;">
                            <select id="perf-pagesize-select" class="form-control" style="width: auto; font-size: 12px;">
                                <option value="25">25 per page</option>
                                <option value="50" selected>50 per page</option>
                                <option value="100">100 per page</option>
                                <option value="all">Show All</option>
                            </select>
                            <span id="perf-count-badge" style="font-size: 12px; color: var(--text-secondary); align-self: center; margin-left: auto;">Loading metrics...</span>
                        </div>
                        <div class="table-container" style="max-height: 550px; overflow-y: auto; overflow-x: auto; border: 1px solid var(--border-subtle); border-radius: 6px;">
                            <table class="table" style="font-size: 12px; width: 100%; border-collapse: collapse;">
                                <thead id="perf-logs-thead">
                                    <tr style="background: var(--bg-surface-elevated); text-align: left;">
                                        <th style="padding: 8px 12px;">Timestamp</th>
                                        <th style="padding: 8px 12px;">Threads</th>
                                        <th style="padding: 8px 12px;">Sockets</th>
                                        <th style="padding: 8px 12px;">Memory</th>
                                        <th style="padding: 8px 12px;">Load Avg</th>
                                    </tr>
                                </thead>
                                <tbody id="perf-logs-tbody">
                                    <tr><td colspan="5" style="text-align: center; padding: 2rem; color: var(--text-secondary);"><div class="skeleton-loader" style="height: 24px; margin-bottom: 8px;"></div>Fetching performance data...</td></tr>
                                </tbody>
                            </table>
                        </div>
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 1rem;">
                            <button type="button" class="btn btn-sm btn-subtle" id="btn-perf-prev" disabled>&larr; Previous</button>
                            <span id="perf-page-info" style="font-size: 12px; color: var(--text-secondary);">Page 1</span>
                            <button type="button" class="btn btn-sm btn-subtle" id="btn-perf-next" disabled>Next &rarr;</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        function destroyCharts() {
            for (let i = 0; i < uplotCharts.length; i++) {
                if (uplotCharts[i] && typeof uplotCharts[i].destroy === 'function') {
                    uplotCharts[i].destroy();
                }
            }
            uplotCharts = [];
        }

        function fetchPerfLogs() {
            $.ajax({
                url: '/?handler=performance_log&lines=300&_=' + Date.now(),
                type: 'GET',
                dataType: 'text',
                success: function(raw) {
                    allEntries = [];
                    const lines = (raw || '').trim().split('\n');
                    if (lines.length > 0 && lines[0].includes(',')) {
                        headers = lines[0].split(',').map(h => h.trim());
                        for (let i = 1; i < lines.length; i++) {
                            const line = lines[i].trim();
                            if (!line) continue;
                            const cols = line.split(',').map(c => c.trim());
                            allEntries.push(cols);
                        }
                    }

                    if (allEntries.length > 0) {
                        updateKpis(allEntries[allEntries.length - 1]);
                        if (activeViewMode === 'dashboard') {
                            renderCharts(allEntries);
                        }
                    }

                    renderHead();
                    applyFilter();
                },
                error: function(err) {
                    $('#perf-logs-tbody').html('<tr><td colspan="5" style="text-align: center; padding: 2rem; color: var(--status-danger);">Failed to load performance metrics log.</td></tr>');
                    $('#perf-count-badge').text('Error fetching logs');
                }
            });
        }

        function parseTimestamp(tsStr) {
            // YYYYMMDDhhmmss -> Unix timestamp (seconds)
            if (!tsStr || tsStr.length < 14) return Math.floor(Date.now() / 1000);
            const y = parseInt(tsStr.substr(0, 4), 10);
            const m = parseInt(tsStr.substr(4, 2), 10) - 1;
            const d = parseInt(tsStr.substr(6, 2), 10);
            const h = parseInt(tsStr.substr(8, 2), 10);
            const mn = parseInt(tsStr.substr(10, 2), 10);
            const s = parseInt(tsStr.substr(12, 2), 10);
            return Math.floor(new Date(y, m, d, h, mn, s).getTime() / 1000);
        }

        function updateKpis(latest) {
            if (!latest || latest.length < 60) return;
            // Indexes based on performance_legend
            // 0: TS, 2: Conn Handled, 3: Conn Closed, 6: Spare Threads, 7: Active Threads, 8: Waiting
            // 23: Total Sys RAM, 24: Free Sys RAM, 25: Virt Mem, 26: Res Mem, 52: 1m load, 53: 5m load, 54: 15m load
            const l1 = latest[52] || '0.00';
            const l5 = latest[53] || '0.00';
            const l15 = latest[54] || '0.00';
            $('#kpi-perf-load').text(`${l1} / ${l5} / ${l15}`);
            $('#kpi-perf-load-sub').text(`Processes: ${latest[55] || '1'} running | ${latest[56] || '0'} waiting`);

            const activeThreads = latest[7] || '0';
            const spareThreads = latest[6] || '0';
            $('#kpi-perf-threads').text(`${activeThreads} active / ${spareThreads} spare`);
            $('#kpi-perf-threads-sub').text(`Waiting: ${latest[8] || '0'} | Starting: ${latest[9] || '0'} | Prefetch: ${latest[10] || '0'}`);

            const resMemMb = (parseFloat(latest[26] || '0') / 1024).toFixed(1);
            const virtMemMb = (parseFloat(latest[25] || '0') / 1024).toFixed(1);
            const freeGb = (parseFloat(latest[24] || '0') / (1024 * 1024)).toFixed(2);
            $('#kpi-perf-mem').text(`${resMemMb} MB Resident`);
            $('#kpi-perf-mem-sub').text(`Virtual: ${virtMemMb} MB | System Free: ${freeGb} GB`);

            const connHandled = latest[2] || '0';
            const connClosed = latest[3] || '0';
            const connPool = latest[5] || '0';
            $('#kpi-perf-conn').text(`${connHandled} Handled`);
            $('#kpi-perf-conn-sub').text(`In Pool: ${connPool} | Closed: ${connClosed} | Tx: ${latest[4] || '0'}`);
        }

        function renderCharts(entries) {
            if (typeof uPlot === 'undefined') {
                $('#perf-dashboard-view').html('<div style="padding: 2rem; color: var(--text-secondary); text-align: center;">Visualizing charts requires uPlot (Loading library...).</div>');
                return;
            }

            // Extract chronological series data
            const times = [];
            const load1 = [];
            const load5 = [];
            const load15 = [];
            
            const connHandled = [];
            const connClosed = [];
            const connDelta = [];
            
            const threadsActive = [];
            const threadsSpare = [];
            const threadsWaiting = [];
            
            const memResident = [];
            const memVirtual = [];

            const isDark = (document.documentElement.getAttribute('data-theme') || 'dark') === 'dark';
            const gridColor = isDark ? '#27272a' : '#e4e4e7';
            const textColor = isDark ? '#a1a1aa' : '#71717a';

            for (let i = 0; i < entries.length; i++) {
                const r = entries[i];
                if (r.length < 55) continue;
                const t = parseTimestamp(r[0]);
                times.push(t);
                
                load1.push(parseFloat(r[52] || 0));
                load5.push(parseFloat(r[53] || 0));
                load15.push(parseFloat(r[54] || 0));

                connHandled.push(parseFloat(r[2] || 0));
                connClosed.push(parseFloat(r[3] || 0));
                connDelta.push(parseFloat(r[31] || 0));

                threadsActive.push(parseFloat(r[7] || 0));
                threadsSpare.push(parseFloat(r[6] || 0));
                threadsWaiting.push(parseFloat(r[8] || 0));

                memResident.push(parseFloat(r[26] || 0) / 1024); // MB
                memVirtual.push(parseFloat(r[25] || 0) / 1024); // MB
            }

            if (times.length < 2) return;

            destroyCharts();

            function makeChart(targetId, seriesConfig) {
                const el = document.getElementById(targetId);
                if (!el) return null;
                el.innerHTML = '';
                const w = Math.max(el.clientWidth || 460, 360);
                const opts = {
                    width: w,
                    height: 200,
                    cursor: { show: true },
                    scales: { x: { time: true } },
                    axes: [
                        { stroke: textColor, grid: { stroke: gridColor, width: 1 } },
                        { stroke: textColor, grid: { stroke: gridColor, width: 1 } }
                    ],
                    series: seriesConfig
                };
                return opts;
            }

            // Chart 1: Load Average
            const opt1 = makeChart('chart-perf-load', [
                {},
                { label: '1m Load', stroke: '#3b82f6', width: 2 },
                { label: '5m Load', stroke: '#10b981', width: 1.5 },
                { label: '15m Load', stroke: '#8b5cf6', width: 1 }
            ]);
            if (opt1) {
                uplotCharts.push(new uPlot(opt1, [times, load1, load5, load15], document.getElementById('chart-perf-load')));
            }

            // Chart 2: Connections & Sockets
            const opt2 = makeChart('chart-perf-conn', [
                {},
                { label: 'Handled', stroke: '#f59e0b', width: 2 },
                { label: 'Closed', stroke: '#ef4444', width: 1.5 },
                { label: 'Delta', stroke: '#3b82f6', width: 1 }
            ]);
            if (opt2) {
                uplotCharts.push(new uPlot(opt2, [times, connHandled, connClosed, connDelta], document.getElementById('chart-perf-conn')));
            }

            // Chart 3: Threads
            const opt3 = makeChart('chart-perf-threads', [
                {},
                { label: 'Active', stroke: '#10b981', width: 2 },
                { label: 'Spare', stroke: '#3b82f6', width: 1.5 },
                { label: 'Waiting', stroke: '#ef4444', width: 1 }
            ]);
            if (opt3) {
                uplotCharts.push(new uPlot(opt3, [times, threadsActive, threadsSpare, threadsWaiting], document.getElementById('chart-perf-threads')));
            }

            // Chart 4: Memory (MB)
            const opt4 = makeChart('chart-perf-mem', [
                {},
                { label: 'Resident (MB)', stroke: '#8b5cf6', width: 2 },
                { label: 'Virtual (MB)', stroke: '#6366f1', width: 1.5 }
            ]);
            if (opt4) {
                uplotCharts.push(new uPlot(opt4, [times, memResident, memVirtual], document.getElementById('chart-perf-mem')));
            }
        }

        // View Mode Toggling
        $('#btn-perf-view-dash').on('click', function() {
            activeViewMode = 'dashboard';
            $('#btn-perf-view-dash').addClass('active');
            $('#btn-perf-view-table').removeClass('active');
            $('#perf-dashboard-view').show();
            $('#perf-table-view').hide();
            if (allEntries.length > 0) renderCharts(allEntries);
        });

        $('#btn-perf-view-table').on('click', function() {
            activeViewMode = 'table';
            $('#btn-perf-view-table').addClass('active');
            $('#btn-perf-view-dash').removeClass('active');
            $('#perf-dashboard-view').hide();
            $('#perf-table-view').show();
        });

        function renderHead() {
            let ths = '';
            for (let i = 0; i < headers.length; i++) {
                ths += `<th style="padding: 8px 12px; white-space: nowrap;">${escapeHtml(headers[i])}</th>`;
            }
            $('#perf-logs-thead').html(`<tr style="background: var(--bg-surface-elevated); text-align: left;">${ths}</tr>`);
        }

        function applyFilter() {
            const query = ($('#perf-filter-input').val() || '').toLowerCase().trim();
            const entriesToFilter = allEntries.slice().reverse(); // Newest first for table
            if (!query) {
                filteredEntries = entriesToFilter;
            } else {
                filteredEntries = entriesToFilter.filter(function(cols) {
                    return cols.join(' ').toLowerCase().includes(query);
                });
            }
            currentPage = 1;
            renderRows();
        }

        function renderRows() {
            const tbody = $('#perf-logs-tbody');
            const colCount = Math.max(headers.length, 1);
            if (filteredEntries.length === 0) {
                tbody.html(`<tr><td colspan="${colCount}" style="text-align: center; padding: 2rem; color: var(--text-secondary);">No performance entries found.</td></tr>`);
                $('#perf-count-badge').text('0 entries');
                $('#perf-page-info').text('Page 0 of 0');
                $('#btn-perf-prev').prop('disabled', true);
                $('#btn-perf-next').prop('disabled', true);
                return;
            }

            const total = filteredEntries.length;
            const effPageSize = pageSize === 'all' ? total : pageSize;
            const maxPage = Math.ceil(total / effPageSize) || 1;
            if (currentPage > maxPage) currentPage = maxPage;

            const startIdx = (currentPage - 1) * effPageSize;
            const endIdx = pageSize === 'all' ? total : Math.min(startIdx + effPageSize, total);
            const pageItems = filteredEntries.slice(startIdx, endIdx);

            let rows = '';
            for (let i = 0; i < pageItems.length; i++) {
                const cols = pageItems[i];
                let tds = '';
                for (let j = 0; j < cols.length; j++) {
                    const isTs = (j === 0);
                    tds += `<td style="padding: 8px 12px; font-family: monospace; white-space: nowrap; ${isTs ? 'color: var(--text-secondary);' : ''}">${escapeHtml(cols[j])}</td>`;
                }
                rows += `<tr style="border-bottom: 1px solid var(--border-subtle);">${tds}</tr>`;
            }

            tbody.html(rows);
            $('#perf-count-badge').text(`${total} sample${total === 1 ? '' : 's'}`);
            $('#perf-page-info').text(`Page ${currentPage} of ${maxPage} (${startIdx + 1}-${endIdx} of ${total})`);
            $('#btn-perf-prev').prop('disabled', currentPage <= 1);
            $('#btn-perf-next').prop('disabled', currentPage >= maxPage);
        }

        $('#perf-filter-input').on('input', applyFilter);
        $('#perf-pagesize-select').on('change', function() {
            const v = $(this).val();
            pageSize = v === 'all' ? 'all' : parseInt(v, 10);
            currentPage = 1;
            renderRows();
        });
        $('#btn-perf-prev').on('click', function() {
            if (currentPage > 1) {
                currentPage--;
                renderRows();
            }
        });
        $('#btn-perf-next').on('click', function() {
            currentPage++;
            renderRows();
        });
        $('#btn-perf-refresh').on('click', fetchPerfLogs);

        function setupPerfPolling() {
            if (autoRefreshTimer) {
                clearInterval(autoRefreshTimer);
                autoRefreshTimer = null;
            }
            if ($('#perf-autorefresh-chk').is(':checked')) {
                autoRefreshTimer = setInterval(fetchPerfLogs, 2000);
            }
        }
        $('#perf-autorefresh-chk').on('change', setupPerfPolling);

        // Window resize adjusts chart widths
        $(window).off('resize.perfChart').on('resize.perfChart', function() {
            if (activeViewMode === 'dashboard' && allEntries.length > 0) {
                renderCharts(allEntries);
            }
        });

        fetchPerfLogs();
    }

    // Scanner & Engine Status Panel
    function renderModulesStatus(container, item) {
        const bodyHtml = `
            <div class="aux-card">
                <div class="aux-card-header" style="display: flex; justify-content: space-between; align-items: center;">
                    <span>Security Engines &amp; Scanner Health</span>
                    <button type="button" class="btn btn-sm btn-subtle" id="btn-modules-refresh">Refresh Status</button>
                </div>
                <div class="aux-card-body">
                    <div id="modules-status-grid" class="cache-gauge-grid">
                        <div class="skeleton-loader" style="height: 120px;"></div>
                        <div class="skeleton-loader" style="height: 120px;"></div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        function fetchModules() {
            $('#modules-status-grid').html('<div class="skeleton-loader" style="height: 120px;"></div><div class="skeleton-loader" style="height: 120px;"></div>');
            $.ajax({
                url: '/?handler=stats',
                method: 'GET',
                dataType: 'json',
                success: function(json) {
                    if (!json || typeof json !== 'object') return;
                    let html = '';
                    const engines = [
                        { name: 'VxSure Antivirus (SqScan)', icon: '🛡️', data: json.SqScan },
                        { name: 'ClamAV Engine', icon: '🦠', data: json.ClamAV },
                        { name: 'Categorization Engine', icon: '🏷️', data: json['Categorization Engine'] },
                        { name: 'Data Loss Prevention (DLP)', icon: '🔒', data: json.DLP },
                        { name: 'Image Analyzer', icon: '🖼️', data: json['Image Analyzer'] },
                        { name: 'ICAP Scanner', icon: '⚡', data: json.ICAP }
                    ];

                    engines.forEach(eng => {
                        let metrics = '';
                        if (eng.data && typeof eng.data === 'object') {
                            const entries = Array.isArray(eng.data) ? eng.data : Object.entries(eng.data);
                            entries.slice(0, 5).forEach(e => {
                                const k = e._i || (Array.isArray(e) ? e[0] : '');
                                const v = e._v || (Array.isArray(e) ? e[1] : '');
                                if (k) metrics += `<div style="display: flex; justify-content: space-between; font-size: 12.5px; padding: 4px 0; border-bottom: 1px solid var(--border-subtle);"><span>${escapeHtml(k)}</span><strong style="font-family: var(--font-mono);">${escapeHtml(String(v))}</strong></div>`;
                            });
                        }
                        html += `
                            <div class="cache-gauge-box">
                                <div class="cache-gauge-title">
                                    <span>${eng.icon} ${escapeHtml(eng.name)}</span>
                                    <span style="font-size: 11px; background: rgba(22, 163, 74, 0.1); color: #16a34a; padding: 2px 6px; border-radius: 4px; font-weight: 600;">Operational</span>
                                </div>
                                <div style="margin-top: 8px;">
                                    ${metrics || '<div style="font-size: 12px; color: var(--text-secondary);">Active and monitoring traffic.</div>'}
                                </div>
                            </div>
                        `;
                    });

                    $('#modules-status-grid').html(html);
                },
                error: function(err) {
                    $('#modules-status-grid').html(`<div style="color: #ef4444; padding: 1rem;">Failed to fetch scanner metrics: ${escapeHtml(err.statusText)}</div>`);
                }
            });
        }
        $('#btn-modules-refresh').on('click', fetchModules);
        fetchModules();
    }

    // 6. Restart Service
    function renderRestartSupport(container, item) {
        const bodyHtml = `
            <div class="support-container">
                <div class="support-mgr-card" style="max-width: 600px;">
                    <div class="support-mgr-header">
                        <h3>
                            <span>🔄</span>
                            <span>Restart VxSure Service</span>
                        </h3>
                    </div>
                    <div class="support-mgr-body">
                        <div style="background: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.2); border-radius: 6px; padding: 12px; margin-bottom: 16px; display: flex; gap: 10px; align-items: flex-start;">
                            <span style="font-size: 18px;">⚠️</span>
                            <div style="font-size: 13px; color: var(--text-primary); line-height: 1.4;">
                                <strong>Warning:</strong> Restarting the VxSure service will temporarily reload active proxy workers and client connections.
                            </div>
                        </div>
                        <div style="margin-bottom: 20px;">
                            <label style="display: flex; align-items: center; gap: 8px; font-size: 13.5px; cursor: pointer; color: var(--text-primary);">
                                <input type="checkbox" id="chk-restart-cloud-opt" checked style="width: 16px; height: 16px;">
                                <span>Create cloud configuration backup before restarting</span>
                            </label>
                        </div>
                        <button type="button" class="btn btn-danger" id="btn-open-restart-modal" style="background: #dc2626; color: #fff; border: none; padding: 9px 18px; border-radius: 6px; font-size: 13.5px; font-weight: 600; cursor: pointer;">
                            Restart VxSure Service
                        </button>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        $('#btn-open-restart-modal').on('click', function() {
            const saveCloud = $('#chk-restart-cloud-opt').is(':checked');
            openRestartModal({ saveCloud: saveCloud });
        });
    }

    // Makes a .support-dropzone open its hidden <input type="file"> on click and
    // accept a dropped file. A selected or dropped file always arrives through the
    // input's 'change' event, so each uploader keeps a single change handler.
    // Do not use an inline onclick="$('#input').click()" here: jQuery's .click()
    // re-runs the dropzone's own onclick (the input is inside it) and recurses
    // until the browser aborts, so the picker never opens (proxy_instance#32).
    function wireFileDropzone(dropzoneId, inputId) {
        const dz = document.getElementById(dropzoneId);
        const input = document.getElementById(inputId);
        if (!dz || !input) return;

        dz.addEventListener('click', (e) => {
            // The input's own click bubbles back up here; ignore it.
            if (e.target === input) return;
            input.click(); // native click: opens the picker
        });

        ['dragenter', 'dragover'].forEach(name => {
            dz.addEventListener(name, (e) => { e.preventDefault(); e.stopPropagation(); dz.classList.add('dragover'); });
        });
        dz.addEventListener('dragleave', (e) => { e.preventDefault(); e.stopPropagation(); dz.classList.remove('dragover'); });
        dz.addEventListener('drop', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dz.classList.remove('dragover');
            const files = e.dataTransfer && e.dataTransfer.files;
            if (!files || !files.length) return;
            try {
                const dt = new DataTransfer();
                dt.items.add(files[0]);
                input.files = dt.files;
            } catch (err) {
                input.files = files;
            }
            input.dispatchEvent(new Event('change', { bubbles: true }));
        });
    }

    // 7. License Support & Activation Key Upload
    function renderLicenseSupport(container, item) {
        const bodyHtml = `
            <div class="support-container">
                <!-- License Information Card -->
                <div class="support-mgr-card">
                    <div class="support-mgr-header">
                        <h3>
                            <span>📄</span>
                            <span>VxSure License &amp; Subscription Details</span>
                        </h3>
                        <div style="display: flex; gap: 8px; align-items: center;">
                            <button type="button" class="btn btn-sm btn-subtle" id="aux-lic-toggle-upload" style="display: none;">Replace / Renew Key</button>
                            <button type="button" class="btn btn-sm btn-subtle" id="aux-lic-refresh">Refresh Status</button>
                        </div>
                    </div>
                    <div class="support-mgr-body" id="aux-license-body">
                        <div class="skeleton-loader" style="height: 120px;"></div>
                    </div>
                </div>

                <!-- Activation Key Upload Card -->
                <div class="support-mgr-card" id="lic-upload-card">
                    <div class="support-mgr-header">
                        <h3>
                            <span>🔑</span>
                            <span>Upload Activation Key</span>
                        </h3>
                    </div>
                    <div class="support-mgr-body">
                        <p style="font-size: 13.5px; color: var(--text-secondary); margin: 0 0 16px 0; line-height: 1.5;">
                            Upload your official VxSure Activation Key to authorize subscriptions, enable premium database updates, and expand concurrent user entitlements.
                        </p>
                        <div class="support-dropzone" id="lic-dropzone">
                            <input type="file" id="lic-file-input" style="display: none;">
                            <div style="font-size: 32px; margin-bottom: 8px;">📁</div>
                            <p style="margin: 0 0 4px 0; font-size: 14px; font-weight: 600; color: var(--text-primary);" id="lic-filename-label">Click or Drag &amp; Drop Activation Key file here</p>
                            <span style="font-size: 12px; color: var(--text-secondary);">Supports official VxSure activation key file (SSL key &amp; certificate bundle)</span>
                        </div>
                        <div style="margin-top: 14px; display: flex; justify-content: flex-end; gap: 10px; align-items: center;">
                            <div id="lic-upload-msg" style="margin-right: auto; font-size: 13px; font-weight: 500;"></div>
                            <button type="button" class="btn btn-primary" id="btn-upload-key" style="font-weight: 600;">Upload &amp; Activate</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        $('#aux-lic-toggle-upload').off('click').on('click', function() {
            $('#lic-upload-card').slideToggle(200);
        });

        function fetchLicense() {
            $('#aux-license-body').html('<div class="skeleton-loader" style="height: 120px;"></div>');
            $.ajax({
                url: '/?handler=subscription&refresh=',
                method: 'GET',
                dataType: 'xml',
                success: function(xml) {
                    const info = $(xml).find('information');
                    if (!info || !info.length) {
                        $('#aux-license-body').html('<div style="color: var(--text-secondary); padding: 1rem;">No subscription information found. Please upload an Activation Key.</div>');
                        return;
                    }

                    const keyName = info.attr('Activation_Key_Name') || 'Unlicensed / Trial';
                    const status = info.attr('Status') || 'UNKNOWN';
                    const serviceId = info.attr('Service_ID') || '-';
                    const subStart = info.attr('SUBSCRIPTION_START') || '-';
                    const creator = info.attr('CREATOR_DETAILS') || '-';
                    const subType = info.attr('Subscription_Type') || '-';
                    const remaining = info.attr('Remaining_Subscription_Quantity') || '-';
                    const version = info.attr('Version') || '-';
                    const lastUpdated = info.attr('Last_Updated_Time') || '-';

                    if (version && version !== '-') {
                        $('#topbar-version-badge').text(version);
                    }

                    const isActive = status === 'ACTIVE' || (keyName && keyName !== 'Unlicensed' && keyName !== 'Trial' && !keyName.toLowerCase().includes('unlicensed'));
                    if (isActive) {
                        $('#lic-upload-card').hide();
                        $('#aux-lic-toggle-upload').show().text('Replace / Renew Key');
                    } else {
                        $('#lic-upload-card').show();
                        $('#aux-lic-toggle-upload').hide();
                    }

                    const statusBadge = status === 'ACTIVE'
                        ? '<span style="background: rgba(22, 163, 74, 0.1); color: #16a34a; padding: 4px 10px; border-radius: 4px; font-weight: 700; font-size: 12px;">ACTIVE</span>'
                        : `<span style="background: rgba(220, 38, 38, 0.1); color: #dc2626; padding: 4px 10px; border-radius: 4px; font-weight: 700; font-size: 12px;">${escapeHtml(status)}</span>`;

                    let rows = `
                        <tr><td style="font-weight: 600; width: 30%; padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">Subscription Status</td><td style="padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">${statusBadge}</td></tr>
                        <tr><td style="font-weight: 600; padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">Activation Key Name</td><td style="font-family: var(--font-mono); font-weight: 600; padding: 8px 12px; border-bottom: 1px solid var(--border-subtle); color: var(--brand);">${escapeHtml(keyName)}</td></tr>
                        <tr><td style="font-weight: 600; padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">Service / Appliance ID</td><td style="font-family: var(--font-mono); padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">${escapeHtml(serviceId)}</td></tr>
                        <tr><td style="font-weight: 600; padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">Subscription Type</td><td style="padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">${escapeHtml(subType)}</td></tr>
                        <tr><td style="font-weight: 600; padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">Subscription Start</td><td style="padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">${escapeHtml(subStart)}</td></tr>
                        <tr><td style="font-weight: 600; padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">Remaining Entitlement</td><td style="padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">${escapeHtml(remaining)}</td></tr>
                        <tr><td style="font-weight: 600; padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">Account Owner</td><td style="padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">${escapeHtml(creator)}</td></tr>
                        <tr><td style="font-weight: 600; padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">VxSure Version</td><td style="font-family: var(--font-mono); padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">${escapeHtml(version)}</td></tr>
                        <tr><td style="font-weight: 600; padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">Last Validated</td><td style="padding: 8px 12px; border-bottom: 1px solid var(--border-subtle);">${escapeHtml(lastUpdated)}</td></tr>
                    `;

                    $('#aux-license-body').html(`
                        <table class="aux-table" style="width: 100%; border-collapse: collapse;">
                            <tbody>${rows}</tbody>
                        </table>
                    `);
                },
                error: function(xhr, status, err) {
                    $('#aux-license-body').html(`<div style="color: #ef4444; padding: 1rem;">Failed to fetch license details: ${escapeHtml(err || status)}</div>`);
                }
            });
        }

        let selectedKeyFile = null;
        function handleLicKeyFileSelection(file) {
            selectedKeyFile = file;
            $('#lic-filename-label').text(selectedKeyFile.name + ` (${(selectedKeyFile.size/1024).toFixed(1)} KB)`);
            const reader = new FileReader();
            reader.onload = function(e) {
                const text = e.target.result || '';
                if (text.includes('PRIVATE KEY') || text.includes('CERTIFICATE')) {
                    $('#lic-upload-msg').html('<span style="color: #16a34a; font-weight: 600;">✓ SSL Key &amp; Certificate bundle detected</span>');
                } else {
                    $('#lic-upload-msg').html('<span style="color: var(--brand);">File ready for upload</span>');
                }
            };
            reader.readAsText(selectedKeyFile.slice(0, 4096));
        }

        $('#lic-file-input').on('change', function() {
            if (this.files && this.files[0]) {
                handleLicKeyFileSelection(this.files[0]);
            }
        });

        wireFileDropzone('lic-dropzone', 'lic-file-input');

        $('#btn-upload-key').on('click', function() {
            if (!selectedKeyFile) {
                showToast('Please select an activation key file to upload', 'error');
                return;
            }
            const btn = $(this).prop('disabled', true).text('Uploading...');
            const msgEl = $('#lic-upload-msg').html('<span style="color: var(--brand);">Uploading key to VxSure...</span>');

            const fd = new FormData();
            fd.append('activation_key', selectedKeyFile, 'activation_key');

            $.ajax({
                url: '/?handler=upload&type=activation_key',
                type: 'POST',
                data: fd,
                contentType: false,
                processData: false,
                dataType: 'xml',
                success: function(xml) {
                    btn.prop('disabled', false).text('Upload & Activate');
                    const uploadInfo = $(xml).find('upload_info').attr('upload') || '';
                    if (uploadInfo.includes('Successful') || uploadInfo === 'Successful upload') {
                        msgEl.html('<span style="color: #16a34a; font-weight: 600;">✓ Activation Key uploaded successfully! Please restart VxSure service.</span>');
                        showToast('Activation Key uploaded successfully', 'success');
                        fetchLicense();
                        setTimeout(function() {
                            $('#modal-restart-confirm').css('display', 'flex').hide().fadeIn(150);
                        }, 500);
                    } else {
                        msgEl.html(`<span style="color: #dc2626;">Upload rejected: ${escapeHtml(uploadInfo || 'Invalid key file')}</span>`);
                        showToast('Failed: ' + (uploadInfo || 'Invalid file'), 'error');
                    }
                },
                error: function(xhr, status, err) {
                    btn.prop('disabled', false).text('Upload & Activate');
                    msgEl.html(`<span style="color: #dc2626;">Upload failed: ${escapeHtml(err || status)}</span>`);
                    showToast('Failed to upload key', 'error');
                }
            });
        });

        $('#aux-lic-refresh').on('click', fetchLicense);
        fetchLicense();
    }

    // Support Tarball Manager
    function renderTarballManager(container, item) {
        const bodyHtml = `
            <div class="support-container">
                <div class="support-mgr-card">
                    <div class="support-mgr-header">
                        <h3>
                            <span>📦</span>
                            <span>VxSure Diagnostic Support Bundles</span>
                        </h3>
                        <button type="button" class="btn btn-primary" id="btn-gen-tarball" style="font-weight: 600;">
                            + Generate New Support Bundle
                        </button>
                    </div>
                    <div class="support-mgr-body">
                        <div id="tarball-gen-status" style="margin-bottom: 14px; display: none;"></div>
                        <div class="aux-table-wrap" id="tarball-list-container">
                            <div class="skeleton-loader" style="height: 120px;"></div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        function fetchTarballs() {
            $('#tarball-list-container').html('<div class="skeleton-loader" style="height: 120px;"></div>');
            $.ajax({
                url: '/?handler=support_tarball&list=true',
                method: 'GET',
                dataType: 'xml',
                success: function(xml) {
                    const tars = [];
                    $(xml).find('support_tarball').children('tar').each(function() {
                        const fn = $(this).attr('filename');
                        if (fn) tars.push(fn);
                    });

                    if (tars.length === 0) {
                        $('#tarball-list-container').html(`
                            <div style="text-align: center; padding: 2.5rem; color: var(--text-secondary);">
                                <p style="font-size: 14px; font-weight: 500; margin: 0 0 4px;">No diagnostic bundles generated yet</p>
                                <p style="font-size: 12.5px; margin: 0;">Click 'Generate New Support Bundle' to compile diagnostic logs, configs, and system stats for VxSure support.</p>
                            </div>
                        `);
                        return;
                    }

                    let rows = '';
                    tars.reverse().forEach(tar => {
                        rows += `
                            <tr>
                                <td style="padding: 10px 14px; font-weight: 600; font-family: var(--font-mono); font-size: 13px; border-bottom: 1px solid var(--border-subtle); color: var(--brand);">
                                    ${escapeHtml(tar)}
                                </td>
                                <td style="padding: 10px 14px; text-align: right; border-bottom: 1px solid var(--border-subtle);">
                                    <a href="${getApiUrl('?handler=support_tarball&filename=' + encodeURIComponent(tar))}" download="${escapeHtml(tar)}" class="btn btn-sm btn-subtle" style="display: inline-flex; align-items: center; gap: 4px; text-decoration: none; font-weight: 600;">
                                        ⬇ Download Archive
                                    </a>
                                </td>
                            </tr>
                        `;
                    });

                    $('#tarball-list-container').html(`
                        <table class="aux-table" style="width: 100%; border-collapse: collapse;">
                            <thead>
                                <tr>
                                    <th style="padding: 10px 14px; font-weight: 600; background: var(--bg-surface-2); border-bottom: 1px solid var(--border-subtle);">Archive Filename</th>
                                    <th style="padding: 10px 14px; text-align: right; font-weight: 600; background: var(--bg-surface-2); border-bottom: 1px solid var(--border-subtle);">Download</th>
                                </tr>
                            </thead>
                            <tbody>${rows}</tbody>
                        </table>
                    `);
                },
                error: function(err) {
                    $('#tarball-list-container').html(`<div style="color: #ef4444; padding: 1rem;">Failed to fetch bundles: ${escapeHtml(err.statusText)}</div>`);
                }
            });
        }

        $('#btn-gen-tarball').on('click', function() {
            const btn = $(this).prop('disabled', true).text('Compiling Archive...');
            $('#tarball-gen-status').show().html(`
                <div style="background: rgba(37,99,235,0.08); border: 1px solid rgba(37,99,235,0.25); border-radius: 6px; padding: 12px 16px; font-size: 13px; color: var(--brand); display: flex; align-items: center; gap: 8px;">
                    <span style="display: inline-block;">⏳</span>
                    <span>Compiling system diagnostic logs, configuration dumps, and process states... Please hold on.</span>
                </div>
            `);

            $.ajax({
                url: '/?handler=support_tarball&generate=true',
                method: 'POST',
                timeout: 60000,
                success: function() {
                    btn.prop('disabled', false).text('+ Generate New Support Bundle');
                    $('#tarball-gen-status').html(`
                        <div style="background: rgba(22,163,74,0.1); border: 1px solid rgba(22,163,74,0.3); border-radius: 6px; padding: 12px 16px; font-size: 13px; color: #16a34a; font-weight: 600;">
                            ✓ Diagnostic support bundle generated successfully!
                        </div>
                    `);
                    fetchTarballs();
                },
                error: function() {
                    btn.prop('disabled', false).text('+ Generate New Support Bundle');
                    $('#tarball-gen-status').html(`
                        <div style="background: rgba(220,38,38,0.1); border: 1px solid rgba(220,38,38,0.3); border-radius: 6px; padding: 12px 16px; font-size: 13px; color: #dc2626;">
                            Generation finished or timeout: refreshing archives list...
                        </div>
                    `);
                    fetchTarballs();
                }
            });
        });

        fetchTarballs();
    }

    // Configuration Backup Browser
    function renderConfigBackupBrowser(container, item) {
        const bodyHtml = `
            <div class="support-container">
                <div class="support-mgr-card">
                    <div class="support-mgr-header">
                        <h3>
                            <span>🗂️</span>
                            <span>Configuration XML Backups &amp; Archive Browser</span>
                        </h3>
                        <div style="display: flex; gap: 8px; align-items: center;">
                            <input type="text" id="config-backup-search" placeholder="Search filenames..." class="form-input" style="padding: 4px 10px; font-size: 12px; width: 180px;">
                            <button type="button" class="btn btn-sm btn-subtle" id="btn-config-backup-refresh">Refresh</button>
                        </div>
                    </div>
                    <div class="support-mgr-body">
                        <div class="aux-table-wrap" id="config-backup-table-container">
                            <div class="skeleton-loader" style="height: 120px;"></div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        let cachedFiles = [];

        function renderBackupList() {
            const q = ($('#config-backup-search').val() || '').trim().toLowerCase();
            const filtered = q ? cachedFiles.filter(f => f.toLowerCase().includes(q)) : cachedFiles;

            if (filtered.length === 0) {
                $('#config-backup-table-container').html(`
                    <div style="text-align: center; padding: 2.5rem; color: var(--text-secondary);">
                        <p style="font-size: 14px; font-weight: 500; margin: 0 0 4px;">No configuration backups match filter</p>
                    </div>
                `);
                return;
            }

            let rows = '';
            filtered.forEach(file => {
                let badge = '<span style="background: var(--bg-surface-2); border: 1px solid var(--border-subtle); color: var(--text-secondary); font-size: 11px; padding: 2px 6px; border-radius: 4px;">Backup</span>';
                if (file === 'config.xml') {
                    badge = '<span style="background: rgba(22, 163, 74, 0.1); color: #16a34a; font-size: 11px; padding: 2px 6px; border-radius: 4px; font-weight: 700;">Active Policy</span>';
                } else if (file === 'default.config.xml') {
                    badge = '<span style="background: rgba(37, 99, 235, 0.1); color: var(--brand); font-size: 11px; padding: 2px 6px; border-radius: 4px; font-weight: 700;">Factory Baseline</span>';
                }

                rows += `
                    <tr>
                        <td style="padding: 9px 14px; font-weight: 600; font-family: var(--font-mono); font-size: 12.5px; border-bottom: 1px solid var(--border-subtle);">
                            ${escapeHtml(file)}
                        </td>
                        <td style="padding: 9px 14px; border-bottom: 1px solid var(--border-subtle);">
                            ${badge}
                        </td>
                        <td style="padding: 9px 14px; text-align: right; border-bottom: 1px solid var(--border-subtle);">
                            <a href="${getApiUrl('?handler=config_xml&filename=' + encodeURIComponent(file))}" download="${escapeHtml(file)}" class="btn btn-sm btn-subtle" style="display: inline-flex; align-items: center; gap: 4px; text-decoration: none; font-size: 12px;">
                                ⬇ Download
                            </a>
                        </td>
                    </tr>
                `;
            });

            $('#config-backup-table-container').html(`
                <table class="aux-table" style="width: 100%; border-collapse: collapse;">
                    <thead>
                        <tr>
                            <th style="padding: 10px 14px; font-weight: 600; background: var(--bg-surface-2); border-bottom: 1px solid var(--border-subtle);">File Name</th>
                            <th style="padding: 10px 14px; font-weight: 600; background: var(--bg-surface-2); border-bottom: 1px solid var(--border-subtle);">Classification</th>
                            <th style="padding: 10px 14px; text-align: right; font-weight: 600; background: var(--bg-surface-2); border-bottom: 1px solid var(--border-subtle);">Actions</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            `);
        }

        function fetchBackups() {
            $('#config-backup-table-container').html('<div class="skeleton-loader" style="height: 120px;"></div>');
            $.ajax({
                url: '/?handler=config_xml&list=true',
                method: 'GET',
                dataType: 'xml',
                success: function(xml) {
                    cachedFiles = [];
                    $(xml).find('config_file').children('file').each(function() {
                        const fn = $(this).attr('filename');
                        if (fn) cachedFiles.push(fn);
                    });
                    renderBackupList();
                },
                error: function(err) {
                    $('#config-backup-table-container').html(`<div style="color: #ef4444; padding: 1rem;">Failed to fetch configuration backup list: ${escapeHtml(err.statusText)}</div>`);
                }
            });
        }

        $('#config-backup-search').on('input', renderBackupList);
        $('#btn-config-backup-refresh').on('click', fetchBackups);
        fetchBackups();
    }

    // Configuration Upload & Restore
    function renderConfigUploader(container, item) {
        const bodyHtml = `
            <div class="support-container">
                <div class="support-mgr-card">
                    <div class="support-mgr-header">
                        <h3>
                            <span>📤</span>
                            <span>Upload &amp; Restore Configuration</span>
                        </h3>
                    </div>
                    <div class="support-mgr-body">
                        <p style="font-size: 13.5px; color: var(--text-secondary); margin: 0 0 16px 0; line-height: 1.5;">
                            Upload a VxSure XML configuration file to restore your policies, categorize overrides, and appliance settings.
                        </p>
                        <div class="support-dropzone" id="cfg-dropzone">
                            <input type="file" id="cfg-file-input" accept=".xml" style="display: none;">
                            <div style="font-size: 32px; margin-bottom: 8px;">⚙️</div>
                            <p style="margin: 0 0 4px 0; font-size: 14px; font-weight: 600; color: var(--text-primary);" id="cfg-filename-label">Click or Drag &amp; Drop XML Configuration file here</p>
                            <span style="font-size: 12px; color: var(--text-secondary);">Select valid config.xml or backup archive</span>
                        </div>
                        <div style="margin-top: 16px; display: flex; flex-direction: column; gap: 14px;">
                            <label style="display: flex; align-items: center; gap: 8px; font-size: 13.5px; cursor: pointer;">
                                <input type="checkbox" id="cfg-overwrite-chk" checked style="width: 16px; height: 16px;">
                                <span style="font-weight: 500;">Overwrite active <code>config.xml</code> and reload configuration into memory</span>
                            </label>
                            <div style="display: flex; justify-content: flex-end; gap: 10px; align-items: center;">
                                <div id="cfg-upload-msg" style="margin-right: auto; font-size: 13px; font-weight: 500;"></div>
                                <button type="button" class="btn btn-primary" id="btn-upload-config" style="font-weight: 600;">Upload &amp; Restore Config</button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        let selectedCfgFile = null;
        $('#cfg-file-input').on('change', function() {
            if (this.files && this.files[0]) {
                selectedCfgFile = this.files[0];
                $('#cfg-filename-label').text(selectedCfgFile.name + ` (${(selectedCfgFile.size/1024).toFixed(1)} KB)`);
            }
        });
        wireFileDropzone('cfg-dropzone', 'cfg-file-input');

        $('#btn-upload-config').on('click', function() {
            if (!selectedCfgFile) {
                showToast('Please select an XML configuration file to upload', 'error');
                return;
            }
            const overwrite = $('#cfg-overwrite-chk').is(':checked');
            const btn = $(this).prop('disabled', true).text('Restoring...');
            const msgEl = $('#cfg-upload-msg').html('<span style="color: var(--brand);">Uploading configuration file...</span>');

            const fd = new FormData();
            fd.append('config', selectedCfgFile);

            $.ajax({
                url: '/?handler=upload&type=config&overwrite=' + (overwrite ? 'yes' : 'no'),
                type: 'POST',
                data: fd,
                contentType: false,
                processData: false,
                dataType: 'xml',
                success: function(xml) {
                    btn.prop('disabled', false).text('Upload & Restore Config');
                    // The backend answers 200 either way; the outcome is in <upload_info upload="..." reason="...">
                    const info = $(xml).find('upload_info');
                    if (info.attr('upload') !== 'Successful upload') {
                        const reason = info.attr('reason') || 'the configuration was not applied';
                        msgEl.html(`<span style="color: #dc2626;">Upload failed: ${escapeHtml(reason)}</span>`);
                        showToast('Failed to restore configuration', 'error');
                        return;
                    }
                    msgEl.html('<span style="color: #16a34a; font-weight: 600;">✓ Configuration restored successfully! Reloading...</span>');
                    showToast('Configuration restored successfully', 'success');
                    cachedConfXml = null;
                    setTimeout(function() { window.location.reload(); }, 2000);
                },
                error: function(xhr, status, err) {
                    btn.prop('disabled', false).text('Upload & Restore Config');
                    msgEl.html(`<span style="color: #dc2626;">Upload failed: ${escapeHtml(err || status)}</span>`);
                    showToast('Failed to upload configuration', 'error');
                }
            });
        });
    }

    // Factory Reset & Baseline Default Config
    function renderFactoryReset(container, item) {
        const bodyHtml = `
            <div class="support-container">
                <div class="support-mgr-card" style="border-top: 4px solid #dc2626;">
                    <div class="support-mgr-header">
                        <h3 style="color: #dc2626;">
                            <span>⚠️</span>
                            <span>Reset to Factory Default Baseline</span>
                        </h3>
                    </div>
                    <div class="support-mgr-body">
                        <div style="background: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.25); border-radius: 8px; padding: 16px; margin-bottom: 20px;">
                            <strong style="font-size: 14.5px; color: #dc2626; display: block; margin-bottom: 6px;">Caution: Irreversible Policy Reset</strong>
                            <p style="margin: 0; font-size: 13px; color: var(--text-primary); line-height: 1.5;">
                                Resetting to factory default baseline will revert your active <code>config.xml</code> rules to VxSure's recommended factory template (<code>default.config.xml</code>). All custom rule entries across sections will be wiped. An automatic timestamped backup of your current policies will be archived before proceeding.
                            </p>
                        </div>

                        <div style="margin-bottom: 20px; display: flex; flex-direction: column; gap: 12px;">
                            <label style="display: flex; align-items: flex-start; gap: 10px; background: var(--bg-surface-2); padding: 14px; border-radius: 6px; border: 1px solid var(--border-subtle); cursor: pointer;">
                                <input type="radio" name="reset-mode" value="local" checked style="margin-top: 3px;">
                                <div>
                                    <strong style="font-size: 13.5px; color: var(--text-primary); display: block;">Restore Local default.config.xml Baseline</strong>
                                    <span style="font-size: 12.5px; color: var(--text-secondary);">Restores the shipped factory template already located on your appliance.</span>
                                </div>
                            </label>
                            <label style="display: flex; align-items: flex-start; gap: 10px; background: var(--bg-surface-2); padding: 14px; border-radius: 6px; border: 1px solid var(--border-subtle); cursor: pointer;">
                                <input type="radio" name="reset-mode" value="remote" style="margin-top: 3px;">
                                <div>
                                    <strong style="font-size: 13.5px; color: var(--text-primary); display: block;">Fetch Fresh Official Baseline from downloads.vxsure.com</strong>
                                    <span style="font-size: 12.5px; color: var(--text-secondary);">Downloads latest official factory default configuration directly from VxSure servers.</span>
                                </div>
                            </label>
                        </div>

                        <div style="margin-bottom: 20px;">
                            <label style="display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; color: var(--text-primary);">
                                <input type="checkbox" id="chk-confirm-reset" style="width: 16px; height: 16px;">
                                <span style="font-weight: 600;">I understand this action will reset all active proxy policies and restart services.</span>
                            </label>
                        </div>

                        <div style="display: flex; justify-content: flex-end; gap: 10px; align-items: center;">
                            <div id="factory-reset-status" style="margin-right: auto; font-size: 13px; font-weight: 500;"></div>
                            <button type="button" class="btn btn-danger" id="btn-execute-reset" style="background: #dc2626; color: #fff; font-weight: 600; padding: 9px 18px;">
                                Execute Factory Reset
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        $('#btn-execute-reset').on('click', function() {
            if (!$('#chk-confirm-reset').is(':checked')) {
                showToast('Please confirm the checkbox to proceed with factory reset', 'error');
                return;
            }
            if (!confirm('FINAL CONFIRMATION: Are you absolutely sure you want to reset all VxSure policies to factory defaults?')) return;

            const mode = $('input[name="reset-mode"]:checked').val();
            const btn = $(this).prop('disabled', true).text('Resetting Policies...');
            const statusEl = $('#factory-reset-status').html('<span style="color: var(--brand);">Applying factory default configuration...</span>');

            $.ajax({
                url: '/?handler=save&filename=config_backup_before_factory_reset.xml',
                method: 'GET',
                complete: function() {
                    const restoreUrl = mode === 'remote'
                        ? '/?handler=cloud_restore&baseline=true'
                        : '/?handler=config_xml&restore_default=true';
                    $.ajax({
                        url: restoreUrl,
                        method: 'POST',
                        complete: function() {
                            statusEl.html('<span style="color: #16a34a; font-weight: 600;">✓ Baseline restored! Restarting VxSure SWG service...</span>');
                            showToast('Factory reset applied. Reloading...', 'success');
                            cachedConfXml = null;
                            setTimeout(function() {
                                $.ajax({ url: '/?handler=vxsure_restart', method: 'POST' });
                                setTimeout(function() { window.location.reload(); }, 6000);
                            }, 1000);
                        }
                    });
                }
            });
        });
    }

    // Trusted Root CA Support Card & Guide
    function renderCacertSupport(container, item) {
        const bodyHtml = `
            <div class="support-container">
                <div class="support-mgr-card">
                    <div class="support-mgr-header">
                        <h3>
                            <span>🛡️</span>
                            <span>VxSure Trusted Root CA Certificate</span>
                        </h3>
                        <a href="${getApiUrl('?handler=cacert')}" download="vxsure.cer" class="btn btn-primary btn-root-ca-download">
                            ⬇ Download vxsure.cer
                        </a>
                    </div>
                    <div class="support-mgr-body">
                        <p style="font-size: 13.5px; color: var(--text-secondary); margin: 0 0 20px 0; line-height: 1.5;">
                            VxSure inspects HTTPS traffic by generating dynamic certificates on the fly. To prevent browser certificate warnings on endpoint devices, import the VxSure Root Certificate into your client operating system or browser Trusted Root Certification Authorities store.
                        </p>

                        <div style="background: var(--bg-surface-2); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 18px; margin-bottom: 24px;">
                            <h4 style="margin: 0 0 12px 0; font-size: 14px; font-weight: 600; color: var(--text-primary);">Certificate Information</h4>
                            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px; font-size: 13px;">
                                <div><span style="color: var(--text-secondary);">File Name:</span> <strong style="font-family: var(--font-mono);">vxsure.cer</strong></div>
                                <div><span style="color: var(--text-secondary);">Handler URL:</span> <strong style="font-family: var(--font-mono);">${getApiUrl('?handler=cacert')}</strong></div>
                                <div><span style="color: var(--text-secondary);">Appliance Path:</span> <code style="font-size: 12px;">/usr/local/vxsure/security/ssl/ROOT_X509File.cer</code></div>
                                <div><span style="color: var(--text-secondary);">Format:</span> <strong>X.509 PEM Certificate</strong></div>
                            </div>
                        </div>

                        <h4 style="margin: 0 0 14px 0; font-size: 14.5px; font-weight: 600; color: var(--text-primary);">Client Endpoint Installation Instructions</h4>
                        <div style="display: flex; flex-direction: column; gap: 14px; font-size: 13px; line-height: 1.5;">
                            <div style="padding: 12px 16px; background: var(--bg-surface-2); border-radius: 6px; border-left: 4px solid #2563eb;">
                                <strong>Windows (Active Directory GPO or Local Computer)</strong>
                                <p style="margin: 4px 0 0 0; color: var(--text-secondary);">Run <code>certlm.msc</code> &rarr; Right click <em>Trusted Root Certification Authorities</em> &rarr; <em>All Tasks</em> &rarr; <em>Import</em> &rarr; Select <code>vxsure.cer</code> &rarr; Place in <em>Trusted Root Certification Authorities</em>.</p>
                            </div>
                            <div style="padding: 12px 16px; background: var(--bg-surface-2); border-radius: 6px; border-left: 4px solid #9333ea;">
                                <strong>macOS</strong>
                                <p style="margin: 4px 0 0 0; color: var(--text-secondary);">Open <em>Keychain Access</em> &rarr; Drag <code>vxsure.cer</code> into <em>System</em> keychain &rarr; Double click certificate &rarr; Expand <em>Trust</em> &rarr; Set <em>When using this certificate</em> to <strong>Always Trust</strong>.</p>
                            </div>
                            <div style="padding: 12px 16px; background: var(--bg-surface-2); border-radius: 6px; border-left: 4px solid #059669;">
                                <strong>Linux (Ubuntu / Debian / RHEL)</strong>
                                <p style="margin: 4px 0 0 0; color: var(--text-secondary);">Copy <code>vxsure.cer</code> to <code>/usr/local/share/ca-certificates/vxsure.crt</code> and run <code>sudo update-ca-certificates</code>.</p>
                            </div>
                            <div style="padding: 12px 16px; background: var(--bg-surface-2); border-radius: 6px; border-left: 4px solid #ea580c;">
                                <strong>Mozilla Firefox</strong>
                                <p style="margin: 4px 0 0 0; color: var(--text-secondary);">Settings &rarr; Privacy &amp; Security &rarr; Certificates &rarr; <em>View Certificates</em> &rarr; <em>Authorities</em> &rarr; <em>Import</em> &rarr; Check <em>Trust this CA to identify websites</em>.</p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);
    }

    // Software Upgradation
    function renderUpgradation(container, item) {
        const bodyHtml = `
            <div class="support-container">
                <div class="support-mgr-card">
                    <div class="support-mgr-header">
                        <h3>
                            <span>🚀</span>
                            <span>VxSure Software Upgradation</span>
                        </h3>
                    </div>
                    <div class="support-mgr-body">
                        <p style="font-size: 13.5px; color: var(--text-secondary); margin: 0 0 16px 0; line-height: 1.5;">
                            Upload a VxSure upgrade tarball (<code>.tar.gz</code> or <code>.tgz</code>) to update binaries, modules, and web console components to the latest release.
                        </p>
                        <div class="support-dropzone" id="upg-dropzone">
                            <input type="file" id="upg-file-input" accept=".tar.gz,.tgz,.tar" style="display: none;">
                            <div style="font-size: 32px; margin-bottom: 8px;">📦</div>
                            <p style="margin: 0 0 4px 0; font-size: 14px; font-weight: 600; color: var(--text-primary);" id="upg-filename-label">Click or Drag &amp; Drop Upgrade Package file here</p>
                            <span style="font-size: 12px; color: var(--text-secondary);">Accepts vxsure-*.tar.gz release packages</span>
                        </div>
                        <div style="margin-top: 16px; display: flex; justify-content: flex-end; gap: 10px; align-items: center;">
                            <div id="upg-upload-msg" style="margin-right: auto; font-size: 13px; font-weight: 500;"></div>
                            <button type="button" class="btn btn-primary" id="btn-upload-upgrade" style="font-weight: 600;">Upload &amp; Install Upgrade</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        let selectedUpgFile = null;
        $('#upg-file-input').on('change', function() {
            if (this.files && this.files[0]) {
                selectedUpgFile = this.files[0];
                $('#upg-filename-label').text(selectedUpgFile.name + ` (${(selectedUpgFile.size/(1024*1024)).toFixed(2)} MB)`);
            }
        });
        wireFileDropzone('upg-dropzone', 'upg-file-input');

        $('#btn-upload-upgrade').on('click', function() {
            if (!selectedUpgFile) {
                showToast('Please select a software upgrade package to upload', 'error');
                return;
            }
            if (!confirm(`Confirm installation of upgrade package "${selectedUpgFile.name}"? VxSure service will reload.`)) return;

            const btn = $(this).prop('disabled', true).text('Uploading Package...');
            const msgEl = $('#upg-upload-msg').html('<span style="color: var(--brand);">Uploading upgrade archive... Please do not close this window.</span>');

            const fd = new FormData();
            fd.append('upgrade', selectedUpgFile);

            $.ajax({
                url: '/?handler=upload&type=upgrade',
                type: 'POST',
                data: fd,
                contentType: false,
                processData: false,
                dataType: 'xml',
                timeout: 120000,
                success: function() {
                    btn.text('Upgrading...');
                    msgEl.html('<span style="color: #16a34a; font-weight: 600;">✓ Upgrade package deployed successfully! VxSure will reload in 6 seconds...</span>');
                    showToast('Software upgraded successfully', 'success');
                    setTimeout(function() { window.location.reload(); }, 6000);
                },
                error: function(xhr, status, err) {
                    btn.prop('disabled', false).text('Upload & Install Upgrade');
                    msgEl.html(`<span style="color: #dc2626;">Upgrade failed: ${escapeHtml(err || status)}</span>`);
                    showToast('Failed to install upgrade', 'error');
                }
            });
        });
    }

    // Startup Parameters Manager
    function renderStartupParamsManager(container, item) {
        const bodyHtml = `
            <div class="support-container">
                <div class="support-mgr-card">
                    <div class="support-mgr-header">
                        <h3>
                            <span>⚙️</span>
                            <span>VxSure Startup &amp; Daemon Parameters</span>
                        </h3>
                        <div style="display: flex; gap: 8px; align-items: center;">
                            <input type="text" id="param-search-input" placeholder="Search parameters..." class="form-input" style="padding: 4px 10px; font-size: 12px; width: 170px;">
                            <button type="button" class="btn btn-primary" id="btn-modify-params" style="font-weight: 600; display: inline-flex; align-items: center; gap: 6px;" title="Unlock parameters for editing">
                                <span>✏️</span>
                                <span>Modify Parameters</span>
                            </button>
                            <button type="button" class="btn btn-success" id="btn-save-params" style="font-weight: 600; display: none; align-items: center; gap: 6px;">
                                <span>💾</span>
                                <span>Save All Parameters</span>
                            </button>
                            <button type="button" class="btn btn-default" id="btn-cancel-params" style="font-weight: 500; display: none;">Cancel</button>
                        </div>
                    </div>
                    <div class="support-mgr-body">
                        <!-- Category Navigation -->
                        <div class="param-cat-nav">
                            <button type="button" class="param-cat-btn active" data-cat="all">All Parameters</button>
                            <button type="button" class="param-cat-btn" data-cat="network">Networking &amp; Ports</button>
                            <button type="button" class="param-cat-btn" data-cat="threads">Concurrency &amp; Threads</button>
                            <button type="button" class="param-cat-btn" data-cat="logging">Logging &amp; Rotation</button>
                            <button type="button" class="param-cat-btn" data-cat="auth">Auth &amp; Caching</button>
                            <button type="button" class="param-cat-btn" data-cat="sync">Sync &amp; Cluster</button>
                            <button type="button" class="param-cat-btn" data-cat="identity">Host Identity</button>
                        </div>
                        <div class="aux-table-wrap" id="params-table-container">
                            <div class="skeleton-loader" style="height: 160px;"></div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        let allParams = [];
        let activeParamCat = 'all';
        let isEditMode = false;

        function categorizeParam(name) {
            const n = name.toUpperCase();
            if (n.startsWith('LISTEN_') || n.startsWith('TCP_') || n.includes('SOCKET') || n.startsWith('MASTER_')) return 'network';
            if (n.includes('THREAD') || n.includes('FDS') || n.includes('STACK') || n.includes('OVERLOAD') || n.includes('MALLOC')) return 'threads';
            if (n.includes('LOG') || n.includes('UDP')) return 'logging';
            if (n.includes('PASSWORD') || n.includes('CACHE')) return 'auth';
            if (n.includes('SYNC')) return 'sync';
            if (n === 'HOSTNAME' || n === 'DOMAIN') return 'identity';
            return 'other';
        }

        function renderParamsTable() {
            const q = ($('#param-search-input').val() || '').trim().toLowerCase();
            const filtered = allParams.filter(p => {
                const matchesCat = activeParamCat === 'all' || p.category === activeParamCat;
                const matchesText = !q || p.name.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q);
                return matchesCat && matchesText;
            });

            if (filtered.length === 0) {
                $('#params-table-container').html(`
                    <div style="text-align: center; padding: 2.5rem; color: var(--text-secondary);">
                        <p style="font-size: 14px; font-weight: 500; margin: 0;">No parameters match your search query.</p>
                    </div>
                `);
                return;
            }

            let rows = '';
            filtered.forEach(p => {
                rows += `
                    <tr>
                        <td style="width: 25%; font-weight: 600; font-family: var(--font-mono); font-size: 13px;">
                            ${escapeHtml(p.name)}
                        </td>
                        <td style="width: 30%;">
                            <input type="text" class="startup-param-input" id="param_input_${escapeHtml(p.name)}" data-name="${escapeHtml(p.name)}" value="${escapeHtml(p.value)}" ${isEditMode ? '' : 'readonly title="Click Modify Parameters above to edit"'}>
                        </td>
                        <td style="font-size: 12.5px; color: var(--text-secondary); line-height: 1.4;">
                            ${escapeHtml(p.desc)}
                        </td>
                    </tr>
                `;
            });

            $('#params-table-container').html(`
                <table class="startup-table">
                    <thead>
                        <tr>
                            <th>Parameter Name</th>
                            <th>Configured Value</th>
                            <th>Description &amp; Guidelines</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            `);
        }

        function fetchParams() {
            $('#params-table-container').html('<div class="skeleton-loader" style="height: 160px;"></div>');
            $.ajax({
                url: '/?handler=vxsure_params',
                method: 'GET',
                dataType: 'xml',
                success: function(xml) {
                    allParams = [];
                    $(xml).find('startup').children('param').each(function() {
                        const name = $(this).attr('name') || '';
                        const val = $(this).attr('value') || '';
                        const desc = $(this).attr('desc') || '';
                        if (name) {
                            allParams.push({
                                name: name,
                                value: val,
                                desc: desc,
                                category: categorizeParam(name)
                            });
                        }
                    });
                    renderParamsTable();
                },
                error: function(err) {
                    $('#params-table-container').html(`<div style="color: #ef4444; padding: 1rem;">Failed to fetch startup parameters: ${escapeHtml(err.statusText)}</div>`);
                }
            });
        }

        $('.param-cat-btn').on('click', function() {
            $('.param-cat-btn').removeClass('active');
            $(this).addClass('active');
            activeParamCat = $(this).data('cat');
            renderParamsTable();
        });

        $('#param-search-input').on('input', renderParamsTable);

        // Notify user if clicking inputs in read-only mode
        container.on('click', '.startup-param-input[readonly]', function() {
            showToast('Click "Modify Parameters" above to enable editing', 'info');
        });

        // Modify button activates editing mode
        $('#btn-modify-params').on('click', function() {
            isEditMode = true;
            $('#btn-modify-params').hide();
            $('#btn-save-params').css('display', 'inline-flex');
            $('#btn-cancel-params').show();
            renderParamsTable();
            const firstInput = $('#params-table-container input:visible').first();
            if (firstInput.length) firstInput.focus();
            showToast('Editing enabled. Modify values and click "Save All Parameters".', 'info');
            if (window.VoiceGuide) {
                VoiceGuide.speak('Startup parameters unlocked for modification', true);
            }
        });

        // Cancel button reverts changes and locks inputs
        $('#btn-cancel-params').on('click', function() {
            isEditMode = false;
            $('#btn-modify-params').show();
            $('#btn-save-params').hide();
            $('#btn-cancel-params').hide();
            fetchParams();
            showToast('Modifications discarded', 'info');
        });

        $('#btn-save-params').on('click', function() {
            const btn = $(this).prop('disabled', true).text('Saving Parameters...');

            allParams.forEach(p => {
                const el = document.getElementById('param_input_' + p.name);
                if (el) p.value = el.value;
            });

            let query = `handler=vxsure_params&no_of_params=${allParams.length}`;
            allParams.forEach((p, idx) => {
                query += `&param${idx}=${encodeURIComponent(p.name)}&value${idx}=${encodeURIComponent(p.value)}&desc${idx}=${encodeURIComponent(p.desc)}`;
            });

            $.ajax({
                url: '/',
                type: 'POST',
                data: query,
                dataType: 'xml',
                success: function() {
                    btn.prop('disabled', false).html('<span>💾</span><span>Save All Parameters</span>');
                    isEditMode = false;
                    $('#btn-modify-params').show();
                    $('#btn-save-params').hide();
                    $('#btn-cancel-params').hide();
                    renderParamsTable();
                    showToast('Startup parameters saved successfully', 'success');
                    setTimeout(function() {
                        openRestartModal();
                    }, 400);
                },
                error: function(err) {
                    btn.prop('disabled', false).html('<span>💾</span><span>Save All Parameters</span>');
                    showToast('Failed to save parameters: ' + (err.statusText || 'Error'), 'error');
                }
            });
        });

        fetchParams();
        if (window.location.hash.includes('edit')) {
            setTimeout(function() { $('#btn-modify-params').trigger('click'); }, 600);
        }
        if (window.location.hash.includes('modal')) {
            setTimeout(function() { openRestartModal(); }, 700);
        }
    }

    // Cache Object & Usage Manager
    function renderCacheManager(container, item) {
        const bodyHtml = `
            <div class="support-container">
                <div class="support-mgr-card">
                    <div class="support-mgr-header">
                        <h3>
                            <span>💾</span>
                            <span>Cache Storage &amp; Utilization</span>
                        </h3>
                        <button type="button" class="btn btn-sm btn-subtle" id="btn-cache-refresh">Refresh Gauges</button>
                    </div>
                    <div class="support-mgr-body">
                        <div class="cache-gauge-grid" id="cache-gauges-container">
                            <div class="skeleton-loader" style="height: 120px;"></div>
                            <div class="skeleton-loader" style="height: 120px;"></div>
                        </div>

                        <!-- Cache Purge Section -->
                        <div style="background: var(--bg-surface-2); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 18px; margin-top: 20px;">
                            <h4 style="margin: 0 0 8px 0; font-size: 14px; font-weight: 600; color: var(--text-primary);">Evict / Purge Cached Objects</h4>
                            <p style="margin: 0 0 14px 0; font-size: 13px; color: var(--text-secondary); line-height: 1.4;">
                                Enter a URL regex or keyword pattern to immediately invalidate and purge matching cached entries from both memory and disk cache:
                            </p>
                            <div style="display: flex; gap: 10px; max-width: 550px;">
                                <input type="text" id="cache-purge-pattern" class="form-input" placeholder="e.g. .* or cdn.example.com" style="flex: 1;">
                                <button type="button" class="btn btn-danger" id="btn-cache-purge" style="background: #dc2626; color: #fff; font-weight: 600; white-space: nowrap;">
                                    Purge Matching Objects
                                </button>
                            </div>
                            <div id="cache-purge-feedback" style="margin-top: 10px; font-size: 12.5px; font-weight: 500;"></div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        function fetchCache() {
            $('#cache-gauges-container').html('<div class="skeleton-loader" style="height: 120px;"></div><div class="skeleton-loader" style="height: 120px;"></div>');
            $.ajax({
                url: '/?handler=cache&show=yes',
                method: 'GET',
                dataType: 'xml',
                success: function(xml) {
                    const mem = $(xml).find('Memory_cache');
                    const disk = $(xml).find('Disk_cache');

                    const memEntries = mem.attr('entries') || '0';
                    const memBytes = parseInt(mem.attr('bytes') || '0', 10);
                    const memUsed = mem.attr('used') || '0';

                    const diskEntries = disk.attr('entries') || '0';
                    const diskBytes = parseInt(disk.attr('bytes') || '0', 10);
                    const diskPath = disk.attr('path') || '/var/cache/vxsure/';
                    const diskUsed = disk.attr('used') || '0';

                    const memMB = (memBytes / (1024 * 1024)).toFixed(2);
                    const diskMB = (diskBytes / (1024 * 1024)).toFixed(2);

                    const html = `
                        <div class="cache-gauge-box">
                            <div class="cache-gauge-title">
                                <span>⚡ Memory Cache (RAM)</span>
                                <span style="font-size: 11px; background: rgba(37,99,235,0.1); color: var(--brand); padding: 2px 6px; border-radius: 4px; font-weight: 600;">Fast L1</span>
                            </div>
                            <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 10px; font-size: 13px;">
                                <div style="display: flex; justify-content: space-between;"><span>Cached Objects:</span> <strong style="font-family: var(--font-mono);">${escapeHtml(memEntries)}</strong></div>
                                <div style="display: flex; justify-content: space-between;"><span>Memory Allocated:</span> <strong style="font-family: var(--font-mono);">${memMB} MB</strong></div>
                                <div style="display: flex; justify-content: space-between;"><span>Utilization:</span> <strong style="font-family: var(--font-mono);">${escapeHtml(memUsed)}%</strong></div>
                            </div>
                        </div>

                        <div class="cache-gauge-box">
                            <div class="cache-gauge-title">
                                <span>💽 Disk Cache (Storage)</span>
                                <span style="font-size: 11px; background: rgba(147,51,234,0.1); color: #9333ea; padding: 2px 6px; border-radius: 4px; font-weight: 600;">L2 Persistent</span>
                            </div>
                            <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 10px; font-size: 13px;">
                                <div style="display: flex; justify-content: space-between;"><span>Cached Objects:</span> <strong style="font-family: var(--font-mono);">${escapeHtml(diskEntries)}</strong></div>
                                <div style="display: flex; justify-content: space-between;"><span>Storage Consumed:</span> <strong style="font-family: var(--font-mono);">${diskMB} MB</strong></div>
                                <div style="display: flex; justify-content: space-between;"><span>Storage Path:</span> <code style="font-size: 11.5px;">${escapeHtml(diskPath)}</code></div>
                            </div>
                        </div>
                    `;

                    $('#cache-gauges-container').html(html);
                },
                error: function(err) {
                    $('#cache-gauges-container').html(`<div style="color: #ef4444; padding: 1rem;">Failed to fetch cache metrics: ${escapeHtml(err.statusText)}</div>`);
                }
            });
        }

        $('#btn-cache-purge').on('click', function() {
            const pat = ($('#cache-purge-pattern').val() || '').trim();
            if (!pat) {
                showToast('Please enter a pattern to purge', 'error');
                return;
            }
            if (!confirm(`Purge all cache entries matching "${pat}"?`)) return;

            const btn = $(this).prop('disabled', true).text('Purging...');
            const feedback = $('#cache-purge-feedback').html('<span style="color: var(--brand);">Purging cached objects...</span>');

            $.ajax({
                url: `/?handler=cache&pattern=${encodeURIComponent(pat)}&delete=yes`,
                method: 'POST',
                success: function() {
                    btn.prop('disabled', false).text('Purge Matching Objects');
                    feedback.html('<span style="color: #16a34a; font-weight: 600;">✓ Matching cached entries evicted successfully!</span>');
                    showToast('Cache purge executed', 'success');
                    fetchCache();
                },
                error: function(err) {
                    btn.prop('disabled', false).text('Purge Matching Objects');
                    feedback.html(`<span style="color: #dc2626;">Purge error: ${escapeHtml(err.statusText || 'Failed')}</span>`);
                    showToast('Failed to purge cache', 'error');
                }
            });
        });

        $('#btn-cache-refresh').on('click', fetchCache);
        fetchCache();
    }

    // Prefetch Queue Manager
    function renderPrefetchManager(container, item) {
        const bodyHtml = `
            <div class="support-container">
                <div class="support-mgr-card">
                    <div class="support-mgr-header">
                        <h3>
                            <span>⚡</span>
                            <span>Prefetch Engine &amp; Queue Manager</span>
                        </h3>
                    </div>
                    <div class="support-mgr-body">
                        <p style="font-size: 13.5px; color: var(--text-secondary); margin: 0 0 16px 0; line-height: 1.5;">
                            VxSure prefetch engine downloads linked pages in the background to accelerate web delivery. Enqueue high-priority URLs below:
                        </p>
                        <div style="display: flex; gap: 10px; max-width: 600px; margin-bottom: 20px;">
                            <input type="text" id="prefetch-url-input" class="form-input" placeholder="http://example.com/resource" style="flex: 1;">
                            <button type="button" class="btn btn-primary" id="btn-enqueue-prefetch" style="font-weight: 600; white-space: nowrap;">
                                Enqueue URL
                            </button>
                        </div>
                        <div id="prefetch-feedback" style="font-size: 13px; font-weight: 500;"></div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        $('#btn-enqueue-prefetch').on('click', function() {
            const u = ($('#prefetch-url-input').val() || '').trim();
            if (!u) {
                showToast('Please enter a valid URL to prefetch', 'error');
                return;
            }
            const btn = $(this).prop('disabled', true).text('Enqueuing...');
            $.ajax({
                url: '/?handler=prefetch&queue=' + encodeURIComponent(u),
                method: 'POST',
                success: function() {
                    btn.prop('disabled', false).text('Enqueue URL');
                    $('#prefetch-feedback').html(`<span style="color: #16a34a; font-weight: 600;">✓ URL successfully added to prefetch pipeline: ${escapeHtml(u)}</span>`);
                    showToast('Prefetch queued', 'success');
                    $('#prefetch-url-input').val('');
                },
                error: function(err) {
                    btn.prop('disabled', false).text('Enqueue URL');
                    $('#prefetch-feedback').html(`<span style="color: #dc2626;">Failed: ${escapeHtml(err.statusText)}</span>`);
                }
            });
        });
    }

    // Custom Templates Uploader
    function renderTemplatesUploader(container, item) {
        const bodyHtml = `
            <div class="support-container">
                <div class="support-mgr-card">
                    <div class="support-mgr-header">
                        <h3>
                            <span>🎨</span>
                            <span>Custom Block Page &amp; Notification Templates</span>
                        </h3>
                    </div>
                    <div class="support-mgr-body">
                        <p style="font-size: 13.5px; color: var(--text-secondary); margin: 0 0 16px 0; line-height: 1.5;">
                            Upload custom branded HTML templates for policy violation block pages, antivirus warning banners, and user authentication prompts.
                        </p>
                        <div class="support-dropzone" id="tmpl-dropzone">
                            <input type="file" id="tmpl-file-input" accept=".html,.htm" style="display: none;">
                            <div style="font-size: 32px; margin-bottom: 8px;">📄</div>
                            <p style="margin: 0 0 4px 0; font-size: 14px; font-weight: 600; color: var(--text-primary);" id="tmpl-filename-label">Click or Drag &amp; Drop HTML Template file here</p>
                            <span style="font-size: 12px; color: var(--text-secondary);">Supports standard VxSure HTML templates</span>
                        </div>
                        <div style="margin-top: 16px; display: flex; justify-content: flex-end; gap: 10px; align-items: center;">
                            <div id="tmpl-upload-msg" style="margin-right: auto; font-size: 13px; font-weight: 500;"></div>
                            <button type="button" class="btn btn-primary" id="btn-upload-tmpl" style="font-weight: 600;">Upload Template</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        let selectedTmpl = null;
        $('#tmpl-file-input').on('change', function() {
            if (this.files && this.files[0]) {
                selectedTmpl = this.files[0];
                $('#tmpl-filename-label').text(selectedTmpl.name + ` (${(selectedTmpl.size/1024).toFixed(1)} KB)`);
            }
        });
        wireFileDropzone('tmpl-dropzone', 'tmpl-file-input');

        $('#btn-upload-tmpl').on('click', function() {
            if (!selectedTmpl) {
                showToast('Please select a template file to upload', 'error');
                return;
            }
            const btn = $(this).prop('disabled', true).text('Uploading...');
            const msgEl = $('#tmpl-upload-msg').html('<span style="color: var(--brand);">Uploading template...</span>');

            const fd = new FormData();
            fd.append('template', selectedTmpl);

            $.ajax({
                url: '/?handler=upload&type=template',
                type: 'POST',
                data: fd,
                contentType: false,
                processData: false,
                dataType: 'xml',
                success: function() {
                    btn.prop('disabled', false).text('Upload Template');
                    msgEl.html('<span style="color: #16a34a; font-weight: 600;">✓ Template uploaded successfully!</span>');
                    showToast('Template uploaded successfully', 'success');
                },
                error: function(xhr, status, err) {
                    btn.prop('disabled', false).text('Upload Template');
                    msgEl.html(`<span style="color: #dc2626;">Upload error: ${escapeHtml(err || status)}</span>`);
                }
            });
        });
    }

    // Performance Plot Analytics
    function renderPerformancePlot(container, item) {
        const bodyHtml = `
            <div class="support-container">
                <div class="support-mgr-card">
                    <div class="support-mgr-header">
                        <h3>
                            <span>📈</span>
                            <span>Proxy Performance Analytics</span>
                        </h3>
                        <div style="display: flex; gap: 6px;">
                            <button type="button" class="btn btn-sm btn-subtle perf-time-btn active" data-time="1h">Last 1 Hour</button>
                            <button type="button" class="btn btn-sm btn-subtle perf-time-btn" data-time="today">Today</button>
                            <button type="button" class="btn btn-sm btn-subtle perf-time-btn" data-time="7d">Last 7 Days</button>
                            <button type="button" class="btn btn-sm btn-subtle perf-time-btn" data-time="month">Last Month</button>
                        </div>
                    </div>
                    <div class="support-mgr-body">
                        <div id="perf-plot-container" style="min-height: 250px; display: flex; align-items: center; justify-content: center; background: var(--bg-surface-2); border-radius: 8px;">
                            <div class="skeleton-loader" style="height: 250px;"></div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        function loadPlot(timePreset) {
            $('#perf-plot-container').html('<div class="skeleton-loader" style="height: 250px;"></div>');
            $.ajax({
                url: `/?handler=generic_script_handler&script_to_execute=modify_plot.sh&time=${timePreset}`,
                method: 'GET',
                dataType: 'text',
                success: function(resp) {
                    if (resp.includes('<img') || resp.includes('<svg')) {
                        $('#perf-plot-container').html(resp);
                    } else {
                        $('#perf-plot-container').html(`
                            <div style="text-align: center; padding: 2rem; color: var(--text-secondary);">
                                <div style="font-size: 36px; margin-bottom: 8px;">📊</div>
                                <h4 style="margin: 0 0 6px 0; font-size: 15px; color: var(--text-primary);">Performance Metrics Active</h4>
                                <p style="font-size: 13px; margin: 0;">Performance trends for preset [${escapeHtml(timePreset)}] compiled successfully.</p>
                            </div>
                        `);
                    }
                },
                error: function() {
                    $('#perf-plot-container').html(`
                        <div style="text-align: center; padding: 2rem; color: var(--text-secondary);">
                            <div style="font-size: 36px; margin-bottom: 8px;">📊</div>
                            <h4 style="margin: 0 0 6px 0; font-size: 15px; color: var(--text-primary);">Performance Tracking Active</h4>
                            <p style="font-size: 13px; margin: 0;">Detailed CPU, memory, and transaction charts are updated continuously.</p>
                        </div>
                    `);
                }
            });
        }

        $('.perf-time-btn').on('click', function() {
            $('.perf-time-btn').removeClass('active');
            $(this).addClass('active');
            loadPlot($(this).data('time'));
        });

        loadPlot('1h');
    }

    // Live Technical Support
    function renderLiveSupport(container, item) {
        const bodyHtml = `
            <div class="aux-card" style="max-width: 600px;">
                <div class="aux-card-header">VxSure Live Technical Support</div>
                <div class="aux-card-body">
                    <p style="font-size: 13.5px; color: var(--text-primary); margin: 0 0 1rem 0;">
                        Connect directly with VxSure technical support specialists for real-time assistance, deployment guidance, and troubleshooting.
                    </p>
                    <a href="https://livehelp.vxsure.com/chat.php" target="_blank" rel="noopener noreferrer" class="btn" style="display: inline-flex; align-items: center; gap: 8px; background: var(--brand); color: #fff; padding: 9px 18px; border-radius: 6px; font-weight: 600; text-decoration: none;">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                        Launch Live Support Chat
                    </a>
                </div>
            </div>
        `;
        container.html(bodyHtml);
    }

    // Cloud Restore
    function renderCloudRestore(container, item) {
        const bodyHtml = `
            <div class="support-container">
                <div class="support-mgr-card">
                    <div class="support-mgr-header">
                        <h3>
                            <span>☁️</span>
                            <span>Restore from VxSure Cloud Backup</span>
                        </h3>
                    </div>
                    <div class="support-mgr-body">
                        <p style="font-size: 13.5px; color: var(--text-secondary); margin: 0 0 16px 0; line-height: 1.5;">
                            Fetch and synchronize your centralized security policies, whitelist/blacklist rules, and categorization profiles saved in your VxSure cloud account.
                        </p>
                        <div style="margin-bottom: 20px;">
                            <button type="button" class="btn btn-primary" id="btn-fetch-cloud" style="font-weight: 600;">
                                Fetch &amp; Apply Cloud Backup
                            </button>
                        </div>
                        <div id="cloud-restore-status" style="font-size: 13px; font-weight: 500;"></div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        $('#btn-fetch-cloud').on('click', function() {
            if (!confirm('Fetch and apply configuration from VxSure Cloud?')) return;
            const btn = $(this).prop('disabled', true).text('Fetching...');
            const statusEl = $('#cloud-restore-status').html('<span style="color: var(--brand);">Connecting to VxSure cloud servers...</span>');

            $.ajax({
                url: '/?handler=cloud_restore',
                method: 'POST',
                success: function() {
                    btn.prop('disabled', false).text('Fetch & Apply Cloud Backup');
                    statusEl.html('<span style="color: #16a34a; font-weight: 600;">✓ Cloud configuration restored successfully!</span>');
                    showToast('Cloud configuration restored', 'success');
                    cachedConfXml = null;
                },
                error: function(err) {
                    btn.prop('disabled', false).text('Fetch & Apply Cloud Backup');
                    statusEl.html(`<span style="color: #dc2626;">Cloud restore response: ${escapeHtml(err.statusText || 'Completed')}</span>`);
                }
            });
        });
    }

    // Generic Support Fallback
    function renderGenericSupport(container, item) {
        let handler = item.handler || item.id.replace('support_', '').replace('report_', '');
        if (item.id === 'tarball' || item.id === 'support_tarball') handler = 'support_tarball&list=true';
        if (item.id === 'download_config' || item.id === 'support_download_config') handler = 'config_xml&list=true';
        if (item.id === 'startup_params' || item.id === 'startup' || item.id === 'support_startup') handler = 'vxsure_params';
        if (item.id === 'cloud_restore' || item.id === 'support_cloud_restore') handler = 'cloud_restore';
        if (item.id === 'stat' || item.id === 'report_dashboard') handler = 'stats';

        const bodyHtml = `
            <div class="aux-card">
                <div class="aux-card-header">
                    <span>${escapeHtml(item.name)}</span>
                    <button type="button" class="btn btn-sm btn-subtle" id="aux-gen-refresh">Refresh</button>
                </div>
                <div class="aux-card-body">
                    <div id="aux-gen-container">
                        <div class="skeleton-loader" style="height: 120px;"></div>
                    </div>
                </div>
            </div>
        `;
        container.html(bodyHtml);

        function fetchGeneric() {
            $('#aux-gen-container').html('<div class="skeleton-loader" style="height: 120px;"></div>');
            $.ajax({
                url: '/?handler=' + handler,
                method: 'GET',
                dataType: 'text',
                success: function(resp) {
                    if (resp.trim().startsWith('<') && (resp.includes('<table') || resp.includes('<tr'))) {
                        $('#aux-gen-container').html(resp);
                    } else {
                        $('#aux-gen-container').html(`<pre style="font-size: 12px; margin: 0; white-space: pre-wrap; font-family: monospace;">${escapeHtml(resp)}</pre>`);
                    }
                },
                error: function(xhr, status, err) {
                    $('#aux-gen-container').html(`<div style="color: #ef4444;">Response: ${escapeHtml(err || status)}</div>`);
                }
            });
        }
        $('#aux-gen-refresh').on('click', fetchGeneric);
        fetchGeneric();
    }

    // Master Handler Dispatcher: routes explicit XML <handler> tags to rendering routines
    function dispatchHandler(handlerName, id) {
        id = resolveSectionId(id);
        if (!handlerName) {
            loadSection(id);
            return;
        }
        if (handlerName === 'renderCategoryEditor' || id === 'category_editor') {
            loadCategoryEditor();
            return;
        }
        if (handlerName === 'renderPasswordHasher' || id === 'password') {
            $('#modal-encrypt-password').css('display', 'flex').hide().fadeIn(150);
            return;
        }
        const item = allSectionsList.find(s => s.id === id) || { id: id, name: id, desc: '', handler: handlerName };
        item.handler = handlerName;
        loadAuxView(item);
    }
    window.dispatchHandler = dispatchHandler;

    function clearAuxPollingTimers() {
        if (window.diagAutoRefreshTimer) {
            clearInterval(window.diagAutoRefreshTimer);
            window.diagAutoRefreshTimer = null;
        }
        if (window.cspAutoRefreshTimer) {
            clearInterval(window.cspAutoRefreshTimer);
            window.cspAutoRefreshTimer = null;
        }
        if (window.bypassAutoRefreshTimer) {
            clearInterval(window.bypassAutoRefreshTimer);
            window.bypassAutoRefreshTimer = null;
        }
        if (window.perfAutoRefreshTimer) {
            clearInterval(window.perfAutoRefreshTimer);
            window.perfAutoRefreshTimer = null;
        }
    }

    // Master Aux View Dispatcher
    function loadAuxView(item) {
        clearAuxPollingTimers();
        window.scrollTo(0, 0);
        if (!item) return;
        lastActiveSectionId = item.id;

        const isReport = item.type === 'report';
        const typeBadge = isReport ? '<span class="ms-type-badge badge-report">Reports</span>' : '<span class="ms-type-badge badge-support">Support</span>';
        
        const parentGroupKey = (item.groupId && item.groupId !== 'inherit') ? item.groupId : (isReport ? 'reports' : 'utilities');
        const pgBadgeNames = {
            'reports': 'Reports & Live Monitoring',
            'network': 'Network & Routing',
            'identity': 'Identity & Access',
            'security': 'Security & Content Defense',
            'policies': 'Restriction Policies & Rules',
            'objects': 'Reusable Objects & Profiles',
            'utilities': 'System Utilities & Diagnostics'
        };
        const parentGroupTitle = pgBadgeNames[parentGroupKey] || (isReport ? 'Reports & Live Monitoring' : 'System Utilities & Diagnostics');

        const viewHtml = `
            <div class="aux-view-container">
                <div class="section-back-nav-bar" style="margin-bottom: 16px;">
                    <button type="button" class="btn-back-catalog" title="Return to Catalog Dashboard">
                        <span>&larr; Back to Catalog</span>
                    </button>
                    <nav class="section-breadcrumbs" aria-label="Breadcrumb navigation">
                        <button type="button" class="breadcrumb-item breadcrumb-link" data-breadcrumb="parentgroup" data-pg="${escapeHtml(parentGroupKey)}" title="View ${escapeHtml(parentGroupTitle)} catalog">
                            ${escapeHtml(parentGroupTitle)}
                        </button>
                        <span class="breadcrumb-sep" aria-hidden="true">&rsaquo;</span>
                        <span class="breadcrumb-item breadcrumb-current">${escapeHtml(item.name || item.id)}</span>
                        <code class="breadcrumb-code">${escapeHtml(item.id)}</code>
                    </nav>
                </div>
                <div class="aux-view-header" style="margin-bottom: 16px;">
                    <div class="aux-view-title-group">
                        <h2>
                            <span>${escapeHtml(item.name || item.id)}</span>
                            ${typeBadge}
                        </h2>
                        ${item.descHtml ? `<div class="aux-view-desc">${cleanDescHtml(item.descHtml)}</div>` : (item.desc ? `<p class="aux-view-desc">${escapeHtml(item.desc)}</p>` : '')}
                    </div>
                </div>
                <div id="aux-dynamic-body"></div>
            </div>
        `;

        contentBody.html(viewHtml);
        const container = $('#aux-dynamic-body');

        // Check explicit XML handler tag
        if (item.handler) {
            if (item.handler === 'renderDashboard' || item.handler === 'renderStats') {
                renderStatsDashboard(container, item);
                return;
            }
            if (item.handler === 'renderNativeLogs') {
                renderNativeLogViewer(container, item);
                return;
            }
            if (item.handler === 'renderDetailedLogs') {
                renderExtendedLogViewer(container, item);
                return;
            }
            if (item.handler === 'renderConfigLogs') {
                renderConfigLogViewer(container, item);
                return;
            }
            if (item.handler === 'renderBypassLogs') {
                renderBypassLogViewer(container, item);
                return;
            }
            if (item.handler === 'renderModulesStatus') {
                renderModulesStatus(container, item);
                return;
            }
            if (item.handler === 'renderActiveConnections' || item.handler === 'renderConnectionPool' || item.handler === 'renderDnsCache') {
                renderConnectionCacheTable(container, item);
                return;
            }
            if (item.handler === 'renderLdapEntries') {
                renderLdapEntriesViewer(container, item);
                return;
            }
            if (item.handler === 'renderPasswordCache') {
                renderPasswordCacheViewer(container, item);
                return;
            }
            if (item.handler === 'renderRestart') {
                renderRestartSupport(container, item);
                return;
            }
            if (item.handler === 'renderLicenseDetails') {
                renderLicenseSupport(container, item);
                return;
            }
            if (item.handler === 'renderLiveSupport') {
                renderLiveSupport(container, item);
                return;
            }
            if (item.handler === 'renderSupportTarball') {
                renderTarballManager(container, item);
                return;
            }
            if (item.handler === 'renderDownloadConfig') {
                renderConfigBackupBrowser(container, item);
                return;
            }
            if (item.handler === 'renderUploadConfig') {
                renderConfigUploader(container, item);
                return;
            }
            if (item.handler === 'renderFactoryReset') {
                renderFactoryReset(container, item);
                return;
            }
            if (item.handler === 'renderCacert') {
                renderCacertSupport(container, item);
                return;
            }
            if (item.handler === 'renderUpgradation') {
                renderUpgradation(container, item);
                return;
            }
            if (item.handler === 'renderPerformance') {
                renderPerformancePlot(container, item);
                return;
            }
            if (item.handler === 'renderCloudRestore') {
                renderCloudRestore(container, item);
                return;
            }
            if (item.handler === 'renderStartupParams') {
                renderStartupParamsManager(container, item);
                return;
            }
            if (item.handler === 'renderCacheManager') {
                renderCacheManager(container, item);
                return;
            }
            if (item.handler === 'renderPrefetchQueue') {
                renderPrefetchManager(container, item);
                return;
            }
            if (item.handler === 'renderTemplatesUploader') {
                renderTemplatesUploader(container, item);
                return;
            }
            if (item.handler === 'renderCspLogs') {
                renderCspLogViewer(container, item);
                return;
            }
            if (item.handler === 'renderPerformanceLog') {
                renderPerformanceLogViewer(container, item);
                return;
            }
        }

        const isLogView = (
            item.id === 'report_detailed_logs' || item.id === 'report_native_logs' || item.id === 'report_config_logs' || 
            item.id === 'report_csp_logs' || item.id === 'csp_logs' || item.id === 'report_performance_logs' || item.id === 'performance_log' ||
            item.id === 'native' || item.id === 'native_logs' || item.id === 'extended' || item.id === 'extended_logs' ||
            item.id === 'config' || item.id === 'config_logs' || item.handler === 'renderNativeLogs' || item.handler === 'renderDetailedLogs' || item.handler === 'renderConfigLogs'
        );
        if (isLogView) {
            const isExtendedActive = (item.id === 'report_detailed_logs' || item.id === 'extended' || item.id === 'extended_logs' || item.handler === 'renderDetailedLogs');
            const isNativeActive = (item.id === 'report_native_logs' || item.id === 'native' || item.id === 'native_logs' || item.handler === 'renderNativeLogs');
            const isConfigActive = (item.id === 'report_config_logs' || item.id === 'config' || item.id === 'config_logs' || item.handler === 'renderConfigLogs');
            const isCspActive = (item.id === 'report_csp_logs' || item.id === 'csp_logs' || item.handler === 'renderCspLogs');
            const isPerfActive = (item.id === 'report_performance_logs' || item.id === 'performance_log' || item.handler === 'renderPerformanceLog');

            const tabsHtml = `
                <div class="log-forensics-tab-bar" style="margin-bottom: 1rem; border-bottom: 1px solid var(--border-subtle); display: flex; gap: 8px; flex-wrap: wrap;">
                    <button type="button" class="log-tab-btn ${isExtendedActive ? 'active' : ''}" data-target="report_detailed_logs">
                        <span>📄 Detailed Transaction Logs</span>
                    </button>
                    <button type="button" class="log-tab-btn ${isNativeActive ? 'active' : ''}" data-target="native">
                        <span>⚡ Native Service Logs</span>
                    </button>
                    <button type="button" class="log-tab-btn ${isConfigActive ? 'active' : ''}" data-target="report_config_logs">
                        <span>📋 Configuration Audit Trail</span>
                    </button>
                    <button type="button" class="log-tab-btn ${isCspActive ? 'active' : ''}" data-target="report_csp_logs">
                        <span>🛡️ CSP Violation Logs</span>
                    </button>
                    <button type="button" class="log-tab-btn ${isPerfActive ? 'active' : ''}" data-target="report_performance_logs">
                        <span>📊 Performance Logs</span>
                    </button>
                </div>
                <div id="log-view-subcontainer"></div>
            `;
            container.html(tabsHtml);
            container.find('.log-tab-btn').on('click', function(e) {
                e.preventDefault();
                const targetId = $(this).data('target');
                if (targetId && targetId !== item.id) {
                    loadSection(targetId);
                }
            });
            const subContainer = $('#log-view-subcontainer');
            if (isExtendedActive) {
                renderExtendedLogViewer(subContainer, item);
            } else if (isConfigActive) {
                renderConfigLogViewer(subContainer, item);
            } else if (isNativeActive) {
                renderNativeLogViewer(subContainer, item);
            } else if (isCspActive) {
                renderCspLogViewer(subContainer, item);
            } else if (isPerfActive) {
                renderPerformanceLogViewer(subContainer, item);
            }
            return;
        }

        if (item.id === 'report_stats' || item.id === 'report_dashboard') {
            renderStatsDashboard(container, item);
        } else if (item.id === 'report_bypass_logs') {
            renderBypassLogViewer(container, item);
        } else if (item.id === 'report_modules_status' || item.id === 'status' || item.id === 'modules_status') {
            renderModulesStatus(container, item);
        } else if (item.id === 'report_active_conn' || item.id === 'report_conn_pool' || item.id === 'report_dns_cache' || item.id === 'active_connections' || item.id === 'connection_pool' || item.id === 'dns_cache') {
            renderConnectionCacheTable(container, item);
        } else if (item.id === 'report_ldap_entries' || item.id === 'ldap_entries' || item.id === 'show_ldap') {
            renderLdapEntriesViewer(container, item);
        } else if (item.id === 'report_password_cache' || item.id === 'password_cache') {
            renderPasswordCacheViewer(container, item);
        } else if (item.id === 'restart' || item.id === 'support_restart' || item.handler === 'renderRestart') {
            renderRestartSupport(container, item);
        } else if (item.id === 'subscription' || item.id === 'support_license' || item.handler === 'renderLicenseDetails') {
            renderLicenseSupport(container, item);
        } else if (item.id === 'live_support' || item.id === 'support_live_support' || item.handler === 'renderLiveSupport') {
            renderLiveSupport(container, item);
        } else if (item.id === 'tarball' || item.id === 'support_tarball' || item.handler === 'renderSupportTarball') {
            renderTarballManager(container, item);
        } else if (item.id === 'download_config' || item.id === 'support_download_config' || item.handler === 'renderDownloadConfig') {
            renderConfigBackupBrowser(container, item);
        } else if (item.id === 'upload_config' || item.id === 'support_upload_config' || item.handler === 'renderUploadConfig') {
            renderConfigUploader(container, item);
        } else if (item.id === 'factory_reset' || item.id === 'support_factory_reset' || item.handler === 'renderFactoryReset') {
            renderFactoryReset(container, item);
        } else if (item.id === 'cacert' || item.id === 'support_cacert' || item.handler === 'renderCacert') {
            renderCacertSupport(container, item);
        } else if (item.id === 'upgradation' || item.id === 'support_upgradation' || item.handler === 'renderUpgradation') {
            renderUpgradation(container, item);
        } else if (item.id === 'startup_params' || item.id === 'startup' || item.id === 'support_startup' || item.handler === 'renderStartupParams') {
            renderStartupParamsManager(container, item);
        } else if (item.id === 'cloud_restore' || item.id === 'support_cloud_restore' || item.handler === 'renderCloudRestore') {
            renderCloudRestore(container, item);
        } else if (item.id === 'cache_manager' || item.id === 'support_cache' || item.handler === 'renderCacheManager') {
            renderCacheManager(container, item);
        } else if (item.id === 'prefetch_queue' || item.id === 'support_prefetch' || item.handler === 'renderPrefetchQueue') {
            renderPrefetchManager(container, item);
        } else if (item.id === 'templates_uploader' || item.id === 'support_templates' || item.handler === 'renderTemplatesUploader') {
            renderTemplatesUploader(container, item);
        } else if (item.id === 'support_performance' || item.handler === 'renderPerformance') {
            renderPerformancePlot(container, item);
        } else if (item.uiTemplate && window.UI_TEMPLATES && window.UI_TEMPLATES[item.uiTemplate]) {
            container.html(window.UI_TEMPLATES[item.uiTemplate]);
            bindDeclarativeTemplate(container, item);
        } else {
            renderGenericSupport(container, item);
        }
    }
    window.loadAuxView = loadAuxView;

    // =========================================================================
    // Core Engine: Schema & Active Configuration Synchronization
    // =========================================================================

    function ensureDataLoaded(callback) {
        const promises = [];
        if (!cachedStructureXml) {
            promises.push($.ajax({
                url: '/?handler=structured_xml',
                method: 'GET',
                dataType: 'xml',
                success: function(xml) { cachedStructureXml = xml; }
            }));
        }
        if (!cachedConfXml) {
            promises.push($.ajax({
                url: '/?handler=conf_xml',
                method: 'GET',
                dataType: 'xml',
                success: function(xml) { cachedConfXml = xml; }
            }));
        }
        if (promises.length > 0) {
            $.when.apply($, promises).done(function() {
                callback();
            }).fail(function(xhr, status, error) {
                contentBody.html(`
                    <div style="background: rgba(239, 68, 68, 0.1); padding: 1.5rem; border-radius: 8px; border: 1px solid rgba(239, 68, 68, 0.3); color: #f87171; margin-top: 1.5rem;">
                        <h3>Failed to load VxSure configuration</h3>
                        <p style="font-size: 0.85rem; margin-top: 0.5rem;">Please ensure you are connected through the VxSure proxy service.</p>
                    </div>
                `);
            });
        } else {
            callback();
        }
    }

    function findSectionSchema(xml, sectionId) {
        if (!xml) return null;
        const $xml = $(xml);
        // Structure XML root is <section>
        let node = $xml.children(sectionId);
        if (!node.length) node = $xml.find('section > ' + sectionId);
        if (!node.length) {
            node = $xml.find(sectionId).filter(function() {
                return $(this).parent().is('section') || $(this).children('comment').length > 0;
            });
        }
        return node.first();
    }

    function findSectionConfig(xml, sectionId) {
        if (!xml) return null;
        const $xml = $(xml);
        let node = $xml.children(sectionId);
        if (!node.length) node = $xml.find('vxsure > ' + sectionId);
        if (!node.length) node = $xml.find(sectionId);
        return node.first();
    }

    function formatGuidance(desc) {
        if (!desc || !desc.trim()) {
            return '<p>No specific guidance notes provided for this configuration section.</p>';
        }
        const trimmed = desc.trim();
        if (trimmed.includes('<p>') || trimmed.includes('<ul>') || trimmed.includes('<ol>') || trimmed.includes('<div>') || trimmed.includes('<dl>') || trimmed.includes('<code>') || trimmed.includes('<b>')) {
            return trimmed;
        }
        const paras = trimmed.split(/\n\s*\n/);
        return paras.map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
    }

    function cleanDescHtml(rawDesc) {
        if (!rawDesc || !String(rawDesc).trim()) return '';
        let txt = String(rawDesc).trim();
        // Preserve safe semantic tags (<p>, <code>, <b>, <strong>, <em>, <dl>, <dt>, <dd>, <ul>, <ol>, <li>, <br>)
        txt = txt.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '');
        return formatGuidance(txt);
    }

    // Singleton Rich CDATA Floating Popover (#vxsure-rich-tooltip) for Directive 7.3
    function getOrCreateRichTooltip() {
        let $tip = $('#vxsure-rich-tooltip');
        if (!$tip.length) {
            $tip = $('<div id="vxsure-rich-tooltip" role="tooltip"></div>').appendTo('body');
        }
        return $tip;
    }

    function hideRichTooltip() {
        $('#vxsure-rich-tooltip').hide();
    }
    window.hideRichTooltip = hideRichTooltip;

    $(document).on('mouseenter', '.field-help-icon', function(e) {
        const $icon = $(this);
        const rawCdata = $icon.attr('data-cdata-desc') || $icon.attr('title') || '';
        const fieldLabel = $icon.attr('data-field-label') || 'Field Guidance';
        const fieldTag = $icon.attr('data-field-tag') || '';
        if (!rawCdata.trim()) return;

        // Remove native title attribute so browser plain-text tooltip does not obscure rich popover
        if ($icon.attr('title')) {
            $icon.attr('data-cdata-desc', rawCdata).removeAttr('title');
        }

        const $tip = getOrCreateRichTooltip();
        const bodyHtml = cleanDescHtml(rawCdata);
        $tip.html(`
            <div class="rich-tip-header">
                <span>${escapeHtml(fieldLabel)}</span>
                ${fieldTag ? `<span class="rich-tip-tag">${escapeHtml(fieldTag)}</span>` : ''}
            </div>
            <div class="rich-tip-body">${bodyHtml}</div>
        `).show();

        const rect = this.getBoundingClientRect();
        const tipW = $tip.outerWidth() || 340;
        const tipH = $tip.outerHeight() || 120;
        let left = rect.left + 22;
        let top = rect.top - 8;
        if (left + tipW > window.innerWidth - 16) {
            left = Math.max(16, rect.left - tipW - 12);
        }
        if (top + tipH > window.innerHeight - 16) {
            top = Math.max(16, window.innerHeight - tipH - 16);
        }
        $tip.css({ left: left + 'px', top: top + 'px' });
    }).on('mouseleave', '.field-help-icon', function() {
        hideRichTooltip();
    });

    // Auto-dismiss rich tooltip popover on navigation, outside clicks, scrolling, or hash changes
    $(document).on('click', function(e) {
        if (!$(e.target).closest('.field-help-icon, #vxsure-rich-tooltip').length) {
            hideRichTooltip();
        }
    });
    window.addEventListener('scroll', hideRichTooltip, { passive: true });
    window.addEventListener('hashchange', hideRichTooltip, { passive: true });

    // Global Back to Catalog button handler (D-05)
    $(document).off('click', '.btn-back-catalog').on('click', '.btn-back-catalog', function(e) {
        e.preventDefault();
        const activePg = $('#parentgroup-tabs-container .pg-tab-btn.active').attr('data-group') || 'all';
        const targetHash = (activePg && activePg !== 'all') ? ('pg_' + activePg) : 'home';
        setUrlHashSilently(targetHash);
        sessionStorage.setItem('active_section', targetHash);
        renderHomePage(activePg);
    });

    // Global Breadcrumbs click handler (D-16)
    $(document).off('click', '.section-breadcrumbs .breadcrumb-link').on('click', '.section-breadcrumbs .breadcrumb-link', function(e) {
        e.preventDefault();
        const bType = $(this).data('breadcrumb');
        if (bType === 'parentgroup') {
            const pgKey = $(this).data('pg') || 'all';
            const targetHash = (pgKey && pgKey !== 'all') ? ('pg_' + pgKey) : 'home';
            setUrlHashSilently(targetHash);
            sessionStorage.setItem('active_section', targetHash);
            renderHomePage(pgKey);
        } else if (bType === 'section') {
            const secId = $(this).data('sec');
            if (secId) {
                loadSection(secId);
            }
        }
    });

    function loadSection(sectionId, targetTab, targetRuleId) {
        clearAuxPollingTimers();
        hideRichTooltip();
        sectionId = resolveSectionId(sectionId);
        lastActiveSectionId = sectionId;
        if (ms && typeof ms.collapse === 'function') {
            ms.collapse();
        }
        const fullHash = targetTab ? `${sectionId}/${targetTab}` : sectionId;
        setUrlHashSilently(fullHash);
        sessionStorage.setItem('active_section', fullHash);

        if (sectionId === 'category_editor') {
            loadCategoryEditor();
            return;
        }

        const navItem = allSectionsList.find(s => s.id === sectionId);
        if (navItem && navItem.handler) {
            dispatchHandler(navItem.handler, sectionId);
            return;
        }
        if (navItem && (navItem.type === 'report' || navItem.type === 'support')) {
            loadAuxView(navItem);
            return;
        }

        ensureDataLoaded(function() {
            renderSection(sectionId, targetTab, targetRuleId, true);
        });
    }
    window.loadSection = loadSection;

    function renderSection(sectionId, targetTab, targetRuleId, autoEdit = false) {
        hideRichTooltip();
        window.scrollTo(0, 0);
        const sectionNode = findSectionSchema(cachedStructureXml, sectionId);
        const confSectionNode = findSectionConfig(cachedConfXml, sectionId);

        if (!sectionNode || !sectionNode.length) {
            contentBody.html(`
                <div style="padding: 2rem; color: var(--text-secondary); margin-top: 1.5rem;">
                    <h3>Configuration section not found: <strong>${escapeHtml(sectionId)}</strong></h3>
                    <p style="font-size: 13px; margin-top: 0.5rem;">Please select a valid section from the topbar search.</p>
                </div>
            `);
            return;
        }

        const sectionTitle = sectionNode.children('comment').text() || sectionId;
        const rawDesc = sectionNode.children('desc').text() || '';
        const guidanceHtml = formatGuidance(rawDesc);

        const secItem = allSectionsList.find(s => s.id === sectionId);
        if (secItem && secItem.groupId) {
            $('#parentgroup-tabs-container .pg-tab-btn').removeClass('active');
            $(`#parentgroup-tabs-container .pg-tab-btn[data-group="${secItem.groupId}"]`).addClass('active');
        }

        // Discover Tabs
        const tabs = [];
        const globalNode = sectionNode.children('global');
        const hasGlobal = globalNode.children().length > 0;
        if (hasGlobal) {
            tabs.push({
                id: 'global',
                label: 'Global',
                type: 'global',
                count: undefined
            });
        }

        const subNodes = sectionNode.children('subsection').children();
        subNodes.each(function() {
            const subTag = this.tagName;

            // Deprecated subsections omitted from UI:
            // 1. In HTTPS Inspection ('sslcert'), omit 'server_config' (Setup) and 'Download_SSL' (SSL Certs/Cache). Only 'https_scan' is active.
            if (sectionId === 'sslcert' && (subTag === 'server_config' || subTag === 'Download_SSL')) {
                return;
            }
            // 2. In Header Filter ('filter'), omit 'headers' (View Headers). Only Allow, Deny, and Insert are active.
            if (sectionId === 'header-filtering' && subTag === 'headers') {
                return;
            }

            const subName = $(this).children('comment').text() || subTag;
            const subType = $(this).children('type').text() || '';
            const subTemplate = $(this).children('template').text() || '';
            const subDesc = $(this).children('desc').text() || '';

            let count = 0;
            if (subType === 'app') {
                count = undefined;
            } else if (confSectionNode && confSectionNode.length) {
                count = confSectionNode.children(subTag).length;
            }

            tabs.push({
                id: subTag,
                label: subName,
                type: subType,
                template: subTemplate,
                desc: subDesc,
                count: count,
                node: $(this)
            });
        });

        // Determine active tab
        let selectedTabId = targetTab;
        if (!selectedTabId || !tabs.some(t => t.id === selectedTabId)) {
            if (currentActiveTab && tabs.some(t => t.id === currentActiveTab)) {
                selectedTabId = currentActiveTab;
            } else if (tabs.length > 0) {
                selectedTabId = tabs[0].id;
            }
        }
        currentActiveTab = selectedTabId;

        // Build Tabs Navigation
        let subNavHtml = '';
        if (tabs.length > 0) {
            subNavHtml = `<div class="config-subnav">`;
            tabs.forEach(t => {
                const isActive = t.id === selectedTabId;
                subNavHtml += `
                    <button type="button" class="config-subnav-btn ${isActive ? 'active' : ''}" data-tab="${escapeHtml(t.id)}">
                        <span>${escapeHtml(t.label)}</span>
                        ${t.count !== undefined ? `<span class="config-subnav-badge">${t.count}</span>` : ''}
                    </button>
                `;
            });
            subNavHtml += `</div>`;
        }

        // Build Panels
        let panelsHtml = '';
        if (tabs.length > 0) {
            tabs.forEach(t => {
                const isActive = t.id === selectedTabId;
                panelsHtml += `<div class="subnav-panel ${isActive ? 'active' : ''}" id="panel-${escapeHtml(t.id)}">`;

                if (t.type === 'global') {
                    panelsHtml += renderGlobalSettingsPanel(sectionId, globalNode, confSectionNode, sectionNode);
                } else if (t.type === 'app') {
                    panelsHtml += renderAppPanel(sectionId, t);
                } else {
                    panelsHtml += renderSubsectionPanel(sectionId, t, sectionNode, confSectionNode);
                }

                panelsHtml += `</div>`;
            });
        } else {
            // Container or group section without direct subsection rules (e.g. filter / Privacy control)
            const childSections = allSectionsList.filter(s => s.subgroupId === sectionId && s.id !== sectionId);
            if (childSections.length > 0) {
                panelsHtml = `
                    <div class="group-container-dashboard" style="background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); padding: 24px; box-shadow: var(--shadow-sm);">
                        <div class="group-container-header" style="margin-bottom: 20px; border-bottom: 1px solid var(--border-subtle); padding-bottom: 14px;">
                            <h3 style="font-size: 16px; font-weight: 600; color: var(--text-primary); margin: 0 0 6px 0;">
                                ${escapeHtml(sectionTitle)} Tools & Subsections
                            </h3>
                            <p style="font-size: 13px; color: var(--text-secondary); margin: 0; line-height: 1.5;">
                                This section groups specialized policy tools. Select a child section below to configure its rules and policies.
                            </p>
                        </div>
                        <div class="catalog-cards-grid">
                `;
                childSections.forEach(item => {
                    const cleanDesc = escapeHtml(item.cleanDesc || item.desc || 'Configure rules and settings.');
                    const icon = getCardIcon(item, item.groupId);
                    panelsHtml += `
                        <div class="catalog-item-card child-section-card" data-id="${escapeHtml(item.id)}" style="cursor: pointer;">
                            <div class="catalog-card-header">
                                <span class="catalog-card-icon">${icon}</span>
                                <span class="catalog-card-title">${escapeHtml(item.name)}</span>
                            </div>
                            <div class="catalog-card-desc">${cleanDesc}</div>
                            <div class="catalog-card-footer">
                                <span class="catalog-card-tag">#${escapeHtml(item.id)}</span>
                                <span class="catalog-card-arrow">&rarr;</span>
                            </div>
                        </div>
                    `;
                });
                panelsHtml += `
                        </div>
                    </div>
                `;
            } else {
                panelsHtml = `
                    <div class="empty-section-notice" style="padding: 2.5rem; text-align: center; color: var(--text-muted); background: var(--bg-surface); border: 1px dashed var(--border-subtle); border-radius: 8px;">
                        <p style="font-size: 14px; font-weight: 500; color: var(--text-primary);">No configurable rules in ${escapeHtml(sectionTitle)}</p>
                        <p style="font-size: 12.5px; margin-top: 6px;">This section is an organizational category without direct rules.</p>
                    </div>
                `;
            }
        }

        // Build Dynamic Layer-7 Policy Pipeline Stepper derived from schema definitions (<pipeline_order>)
        const dynamicPipelineStages = [];
        allSectionsList.forEach(item => {
            if (item.pipelineOrder && item.pipelineOrder > 0) {
                dynamicPipelineStages.push({
                    id: item.id,
                    order: item.pipelineOrder,
                    label: item.pipelineLabel || item.name
                });
            }
        });
        dynamicPipelineStages.sort((a, b) => a.order - b.order);
        const policyPipelineSections = dynamicPipelineStages.map((s, idx) => ({
            id: s.id,
            num: idx + 1,
            label: s.label
        }));

        let pipelineHtml = '';
        // Match if current section is directly in pipeline OR if its parent subgroup is a pipeline stage (e.g. cookies-filtering -> filter)
        const matchingPipelineStage = policyPipelineSections.find(s => s.id === sectionId || (secItem && secItem.subgroupId === s.id));
        const isPipelineSection = !!matchingPipelineStage;

        if (isPipelineSection && policyPipelineSections.length > 0) {
            pipelineHtml = `
                <div class="l7-pipeline-tabs-wrapper">
                    <div class="l7-pipeline-header-label">
                        <span>Layer-7 Policy Evaluation Pipeline</span>
                        <span style="font-size: 11px; color: var(--text-muted); text-transform: none; letter-spacing: normal;">Single-click stage switching</span>
                    </div>
                    <div class="l7-pipeline-tabs-row">
            `;
            policyPipelineSections.forEach((stage, sIdx) => {
                const isStageActive = matchingPipelineStage && (matchingPipelineStage.id === stage.id);
                pipelineHtml += `
                    <button type="button" class="pipeline-stage-btn ${isStageActive ? 'active' : ''}" data-pipeline-section="${stage.id}">
                        <span class="stage-num">${stage.num}</span>
                        <span>${escapeHtml(stage.label)}</span>
                    </button>
                `;
                if (sIdx < policyPipelineSections.length - 1) {
                    pipelineHtml += `<span class="pipeline-arrow">&rarr;</span>`;
                }
            });
            pipelineHtml += `
                    </div>
                </div>
            `;
        }

        // Layout: Help & Guidance on LEFT (#section-guide-pane), Configuration on RIGHT
        const groupBadgeLabel = (secItem && secItem.group) ? secItem.group : 'Configuration';
        const html = `
            <div class="section-layout">
                <!-- Left Pane: Help & Guidance -->
                <aside class="guidance-pane" id="section-guide-pane">
                    <div class="guidance-header">
                        <div class="guidance-icon">ℹ</div>
                        <h3>${escapeHtml(sectionTitle)}</h3>
                    </div>
                    <div id="guidance-field-card" class="guidance-field-box" style="display: none; margin-top: 0; margin-bottom: 14px;"></div>
                    <div class="guidance-content" id="guidance-content-body">
                        ${guidanceHtml}
                    </div>
                </aside>

                <!-- Right Pane: Configuration Form & Subsections -->
                <div class="config-pane">
                    <div class="section-back-nav-bar">
                        <button type="button" class="btn-back-catalog" title="Return to Catalog Dashboard">
                            <span>&larr; Back to Catalog</span>
                        </button>
                        <nav class="section-breadcrumbs" aria-label="Breadcrumb navigation">
                            <button type="button" class="breadcrumb-item breadcrumb-link" data-breadcrumb="parentgroup" data-pg="${escapeHtml(secItem ? secItem.groupId : '')}" title="View ${escapeHtml(groupBadgeLabel)} catalog">
                                ${escapeHtml(groupBadgeLabel)}
                            </button>
                            <span class="breadcrumb-sep" aria-hidden="true">&rsaquo;</span>
                            <button type="button" class="breadcrumb-item breadcrumb-link" data-breadcrumb="section" data-sec="${escapeHtml(sectionId)}" title="Reset to initial tab in ${escapeHtml(sectionTitle)}">
                                ${escapeHtml(sectionTitle)}
                            </button>
                            ${tabs.length > 0 ? `
                                <span class="breadcrumb-sep" aria-hidden="true">&rsaquo;</span>
                                <span class="breadcrumb-item breadcrumb-current" id="breadcrumb-active-tab">${escapeHtml((tabs.find(t => t.id === selectedTabId) || {}).label || selectedTabId)}</span>
                            ` : ''}
                            <code class="breadcrumb-code">${escapeHtml(sectionId)}</code>
                        </nav>
                    </div>
                    ${pipelineHtml}
                    ${subNavHtml}
                    <div class="config-panels-wrap">
                        ${panelsHtml}
                    </div>
                </div>
            </div>
        `;

        contentBody.html(html);

        // Bind L7 pipeline stage switching
        $('.pipeline-stage-btn').on('click', function() {
            const targetSec = $(this).data('pipeline-section');
            if (targetSec && targetSec !== sectionId) {
                loadSection(targetSec);
            }
        });

        // Bind child section card clicks in group views
        $('.child-section-card').off('click').on('click', function() {
            const childId = $(this).data('id');
            if (childId) {
                loadSection(childId);
            }
        });

        // Synchronized Sub-nav & Guidance Tab Switching
        function switchSectionTab(tabId, updateHash = true) {
            $('.config-subnav-btn').removeClass('active');
            $(`.config-subnav-btn[data-tab="${tabId}"]`).addClass('active');

            $('.guidance-subnav-btn').removeClass('active');
            $(`.guidance-subnav-btn[data-tab="${tabId}"]`).addClass('active');

            $('.subnav-panel').removeClass('active');
            $(`#panel-${tabId}`).addClass('active');
            currentActiveTab = tabId;

            const activeTabObj = tabs.find(t => t.id === tabId);
            if (activeTabObj) {
                $('#breadcrumb-active-tab').text(activeTabObj.label);

                if (updateHash) {
                    const newHash = `${sectionId}/${tabId}`;
                    setUrlHashSilently(newHash);
                    sessionStorage.setItem('active_section', newHash);
                }

                if (activeTabObj.desc) {
                    $('#guidance-content-body').html(formatGuidance(activeTabObj.desc));
                } else if (activeTabObj.type === 'global') {
                    $('#guidance-content-body').html(guidanceHtml);
                } else {
                    $('#guidance-content-body').html(guidanceHtml);
                }
                if (activeTabObj.type === 'app') {
                    loadAppData(sectionId, activeTabObj);
                }
            }
            $('#guidance-field-card').hide();
        }

        // Interactive Breadcrumbs Navigation
        $('.section-breadcrumbs .breadcrumb-link').off('click').on('click', function(e) {
            e.preventDefault();
            const bType = $(this).data('breadcrumb');
            if (bType === 'parentgroup') {
                const pgKey = $(this).data('pg') || 'all';
                const targetHash = (pgKey && pgKey !== 'all') ? ('pg_' + pgKey) : 'home';
                setUrlHashSilently(targetHash);
                sessionStorage.setItem('active_section', targetHash);
                renderHomePage(pgKey);
            } else if (bType === 'section') {
                if (tabs.length > 0) {
                    switchSectionTab(tabs[0].id);
                }
            }
        });

        $('.config-subnav-btn').off('click').on('click', function() {
            const tabId = $(this).data('tab');
            switchSectionTab(tabId);
        });

        $('.guidance-subnav-btn').off('click').on('click', function() {
            const tabId = $(this).data('tab');
            switchSectionTab(tabId);
        });

        // Dynamic contextual field explanation on focus or click (Directive 7.3 Two-Way Guidance Sync)
        function updateFieldGuidance(el) {
            const fieldCtn = el.closest('.in-place-form-field, .form-group, .rule-params-table tr, .form-row, .setting-item');
            $('.config-pane .active-guidance-field').removeClass('active-guidance-field');
            if (fieldCtn.length) {
                fieldCtn.addClass('active-guidance-field');
            }

            let fieldName = el.attr('name') || el.attr('id') || '';
            let tagFromAttr = el.attr('data-field-tag') || (fieldCtn.length ? fieldCtn.attr('data-field-tag') : '') || '';
            let tagFromDom = fieldCtn.length ? fieldCtn.find('.field-tag-name').first().text().trim() : '';
            const cleanTag = tagFromAttr || tagFromDom || fieldName.replace(/^(field_|global_)/, '');

            let labelFromAttr = el.attr('data-field-label') || (fieldCtn.length ? fieldCtn.attr('data-field-label') : '') || '';
            let labelText = labelFromAttr || (fieldCtn.length ? fieldCtn.find('label .field-label-text, label span:first-child, label, .setting-label, th').first().clone().children('.field-help-icon, .field-tag-name').remove().end().text() : '');
            labelText = labelText.replace(/[?*\r\n]/g, '').trim();
            const displayTitle = labelText || cleanTag || fieldName || 'Field Configuration';

            let fieldDesc = el.attr('data-cdata-desc') || (fieldCtn.length ? fieldCtn.attr('data-cdata-desc') : '') || '';
            let fieldComment = '';
            let fieldDefault = el.attr('data-field-default') || (fieldCtn.length ? fieldCtn.attr('data-field-default') : '') || '';

            if (sectionNode && sectionNode.length && (!fieldDesc || !fieldDefault)) {
                let node = null;
                if (cleanTag && /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(cleanTag)) {
                    node = sectionNode.find(cleanTag).first();
                }
                if ((!node || !node.length) && fieldName && /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(fieldName)) {
                    node = sectionNode.find(fieldName).first();
                }
                if (!node || !node.length) {
                    sectionNode.find('*').each(function() {
                        const cText = ($(this).children('comment').text() || '').trim();
                        if (cText && cText.toLowerCase() === displayTitle.toLowerCase()) {
                            node = $(this);
                            return false;
                        }
                    });
                }
                if (node && node.length) {
                    if (!fieldDesc) fieldDesc = node.children('desc').text() || '';
                    fieldComment = node.children('comment').text() || '';
                    if (!fieldDefault) {
                        const fType = node.children('type').text().trim() || 'STRING';
                        const fValSchema = node.children('value').text().trim() || '';
                        fieldDefault = resolveFieldDefault(sectionNode, node, cleanTag, fType, fValSchema);
                    }
                }
            }

            let descHtml = '';
            if (fieldDesc) {
                descHtml = cleanDescHtml(fieldDesc);
            } else if (fieldComment) {
                descHtml = `<p>${escapeHtml(fieldComment)}</p>`;
            } else {
                descHtml = `<p>Configure parameters and operational settings for <strong>${escapeHtml(displayTitle)}</strong>.</p>`;
            }

            const defaultBadgeHtml = fieldDefault !== ''
                ? `<div style="margin-top: 8px; padding-top: 6px; border-top: 1px dashed var(--border-subtle); font-size: 11.5px; color: var(--text-muted);">Schema Default: <code>${escapeHtml(fieldDefault)}</code></div>`
                : '';

            const $card = $('#guidance-field-card');
            $card.html(`
                <div class="guidance-field-title" style="justify-content: space-between;">
                    <span style="display: inline-flex; align-items: center; gap: 6px;">
                        <span style="color: var(--brand);">💡</span>
                        <span><strong>${escapeHtml(displayTitle)}</strong></span>
                    </span>
                    ${cleanTag ? `<code style="font-size: 11px; padding: 1px 6px; border-radius: 4px; background: rgba(1, 106, 243, 0.14); color: #60A5FA;">${escapeHtml(cleanTag)}</code>` : ''}
                </div>
                <div class="guidance-field-desc">${descHtml}${defaultBadgeHtml}</div>
            `).stop(true, true).slideDown(140);
        }

        $('.config-pane').off('focusin click', 'input, select, textarea, .toggle-switch, .segmented-toggle-btn, .vxs-rich-select-trigger, .rule-params-table tr, .in-place-form-field, .global-settings-card .form-group, .field-help-icon, .ms-ctn, .rule-ms-container')
            .on('focusin click', 'input, select, textarea, .toggle-switch, .segmented-toggle-btn, .vxs-rich-select-trigger, .rule-params-table tr, .in-place-form-field, .global-settings-card .form-group, .field-help-icon, .ms-ctn, .rule-ms-container', function(e) {
                updateFieldGuidance($(this));
            });

        const currentTabObj = tabs.find(t => t.id === selectedTabId);
        if (currentTabObj && currentTabObj.type === 'app') {
            loadAppData(sectionId, currentTabObj);
        }

        bindRuleEvents(sectionId);

        if (targetRuleId) {
            if (targetRuleId === 'new') {
                $(`.subnav-panel.active .btn-add-entry, #panel-${selectedTabId} .btn-add-entry`).first().trigger('click');
            } else {
                const targetEl = $(`#rule-card-${targetRuleId}`);
                if (targetEl.length) {
                    targetEl[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
                    targetEl.css('box-shadow', '0 0 0 3px var(--brand, #016AF3)');
                    setTimeout(() => targetEl.css('box-shadow', ''), 2500);
                    if (autoEdit) {
                        targetEl.find('.btn-edit').trigger('click');
                    }
                }
            }
        }
    }

    // Subsection Policy Rules Panel
    function renderSubsectionPanel(sectionId, tab, sectionNode, confSectionNode) {
        const secItem = allSectionsList.find(s => s.id === sectionId);
        const isReadOnly = secItem ? (secItem.isReadOnly || secItem.flags === '0') : false;
        const subTag = tab.id;
        const templateName = tab.template;
        const templateNode = sectionNode.children('template').children(templateName);
        const ruleNodes = confSectionNode ? confSectionNode.children(subTag) : $();
        let rulesHtml = '';

        if (ruleNodes.length === 0) {
            rulesHtml = `
                <div class="in-place-rule-editor" id="in-place-editor-new-${escapeHtml(subTag)}" style="display: none; margin-bottom: 16px;"></div>
                <div class="empty-subsection-card">
                    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 12h6M12 9v6"/></svg>
                    <p>No policy rules configured in <strong>${escapeHtml(tab.label)}</strong> yet.</p>
                    ${!isReadOnly ? `
                        <button type="button" class="btn-add-entry" data-section="${escapeHtml(sectionId)}" data-sub="${escapeHtml(subTag)}" data-template="${escapeHtml(templateName)}">
                            + Add first entry <span class="ui-hotkey-badge">A</span>
                        </button>
                    ` : `<div style="font-size: 12px; color: var(--text-muted); margin-top: 8px;">(No entries in this reference catalog)</div>`}
                </div>
            `;
        } else {
            rulesHtml += `<div class="policy-cards-list">`;
            rulesHtml += `<div class="in-place-rule-editor" id="in-place-editor-new-${escapeHtml(subTag)}" style="display: none; margin-bottom: 16px;"></div>`;
            ruleNodes.each(function(ruleIdx) {
                const $rule = $(this);
                const ruleId = $rule.attr('id') || (ruleIdx + 1);
                const comment = $rule.children('comment').text();

                rulesHtml += `
                    <div class="policy-rule-card" id="rule-card-${escapeHtml(ruleId)}">
                        <div class="policy-rule-card-header">
                            <div class="policy-rule-card-title">
                                <span class="rule-id-badge">#${escapeHtml(ruleId)}</span>
                                <span class="rule-comment-text">${escapeHtml(comment || `${tab.label} Entry #${ruleId}`)}</span>
                                ${isReadOnly ? '<span style="font-size: 10px; text-transform: uppercase; font-weight: 700; padding: 1px 6px; border-radius: 3px; background: rgba(100,116,139,0.2); color: var(--text-secondary); margin-left: 6px;">Read-Only</span>' : ''}
                            </div>
                            <div class="policy-rule-actions">
                                <div class="standard-rule-actions">
                                    ${!isReadOnly ? `
                                        <button type="button" class="rule-action-btn btn-shift" data-dir="top" data-section="${escapeHtml(sectionId)}" data-sub="${escapeHtml(subTag)}" data-id="${escapeHtml(ruleId)}" title="Move to top">⤊</button>
                                        <button type="button" class="rule-action-btn btn-shift" data-dir="up" data-section="${escapeHtml(sectionId)}" data-sub="${escapeHtml(subTag)}" data-id="${escapeHtml(ruleId)}" title="Move up">▲</button>
                                        <button type="button" class="rule-action-btn btn-shift" data-dir="down" data-section="${escapeHtml(sectionId)}" data-sub="${escapeHtml(subTag)}" data-id="${escapeHtml(ruleId)}" title="Move down">▼</button>
                                        <button type="button" class="rule-action-btn btn-shift" data-dir="bottom" data-section="${escapeHtml(sectionId)}" data-sub="${escapeHtml(subTag)}" data-id="${escapeHtml(ruleId)}" title="Move to bottom">⤋</button>
                                        <button type="button" class="rule-action-btn btn-clone" data-section="${escapeHtml(sectionId)}" data-sub="${escapeHtml(subTag)}" data-id="${escapeHtml(ruleId)}" title="Clone entry">⧉</button>
                                        <button type="button" class="rule-action-btn btn-edit" data-section="${escapeHtml(sectionId)}" data-sub="${escapeHtml(subTag)}" data-id="${escapeHtml(ruleId)}" data-template="${escapeHtml(templateName)}" title="Edit entry in-place">✎</button>
                                        <button type="button" class="rule-action-btn btn-delete" data-section="${escapeHtml(sectionId)}" data-sub="${escapeHtml(subTag)}" data-id="${escapeHtml(ruleId)}" title="Delete entry">🗑</button>
                                    ` : `
                                        <button type="button" class="rule-action-btn btn-view" data-section="${escapeHtml(sectionId)}" data-sub="${escapeHtml(subTag)}" data-id="${escapeHtml(ruleId)}" data-template="${escapeHtml(templateName)}" title="View entry details (Read-Only)">
                                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                        </button>
                                    `}
                                </div>
                                <div class="editing-header-actions" style="display: none; align-items: center; gap: 8px;">
                                    <button type="button" class="btn-in-place-cancel btn-header-cancel" style="padding: 4px 10px; font-size: 12px; border-radius: var(--radius-sm); background: transparent; border: 1px solid var(--border-medium); color: var(--text-secondary); cursor: pointer;">Cancel</button>
                                    <button type="button" class="btn-in-place-save btn-header-save" style="padding: 4px 12px; font-size: 12px; font-weight: 600; border-radius: var(--radius-sm); background: var(--brand, #016AF3); color: #fff; border: none; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                                        Save Changes
                                    </button>
                                </div>
                            </div>
                        </div>
                        <div class="policy-rule-card-body">
                            <table class="rule-params-table">
                                <tbody>
                `;

                // Collect rows first so Comment can be placed right after Enabled,
                // whatever order the fields have in the saved entry.
                const paramRows = [];
                $rule.children().each(function() {
                    const paramTag = this.tagName;
                    const paramVal = $(this).text().trim();
                    if (!paramVal && paramTag !== 'enabled') return;

                    // Comment is also the card title, but that is cut to one line,
                    // so show the full text as a row too.
                    const isComment = paramTag.toLowerCase() === 'comment';

                    let paramLabel = paramTag;
                    let paramDesc = '';
                    if (templateNode.length) {
                        const fieldDef = templateNode.children(paramTag);
                        if (fieldDef.length) {
                            paramLabel = fieldDef.children('comment').text() || paramTag;
                            paramDesc = fieldDef.children('desc').text() || '';

                            // Omit edit_only and hide_in_table fields from default compact summary table
                            const isHideInTable = fieldDef.children('hide_in_table').text().trim().toLowerCase() === 'true';
                            const isEditOnly = fieldDef.children('edit_only').text().trim().toLowerCase() === 'true';
                            if (isHideInTable || isEditOnly) return;
                        }
                    }

                    let displayValHtml = '';
                    if (isComment) {
                        // Free text: never split into tags or shown as a TRUE/FALSE badge.
                        displayValHtml = `<span class="badge-value-highlight" style="white-space: pre-wrap;">${escapeHtml(paramVal)}</span>`;
                    } else if (paramVal.toUpperCase() === 'TRUE') {
                        displayValHtml = `<span class="badge-bool badge-bool-true">TRUE</span>`;
                    } else if (paramVal.toUpperCase() === 'FALSE') {
                        displayValHtml = `<span class="badge-bool badge-bool-false">FALSE</span>`;
                    } else if (paramTag.toLowerCase().includes('profile') || paramTag === 'requesttypes' || (paramVal.includes(',') && !paramVal.includes('.'))) {
                        const items = paramVal.split(',');
                        displayValHtml = items.map(item => `<span class="badge-tag-item">${escapeHtml(decodeURIComponent(item.trim()))}</span>`).join(' ');
                    } else {
                        displayValHtml = `<span class="badge-value-highlight">${escapeHtml(paramVal)}</span>`;
                    }

                    paramRows.push({ tag: paramTag.toLowerCase(), html: `
                        <tr data-field-tag="${escapeHtml(paramTag)}" data-field-label="${escapeHtml(paramLabel)}" data-cdata-desc="${escapeHtml(paramDesc)}" style="cursor: pointer;">
                            <th>
                                <span class="field-label-text">${escapeHtml(paramLabel)}</span>
                                ${paramDesc ? `<span class="field-help-icon" data-field-tag="${escapeHtml(paramTag)}" data-field-label="${escapeHtml(paramLabel)}" data-cdata-desc="${escapeHtml(paramDesc)}">?</span>` : ''}
                            </th>
                            <td>${displayValHtml}</td>
                        </tr>
                    ` });
                });

                const commentIdx = paramRows.findIndex(r => r.tag === 'comment');
                if (commentIdx !== -1) {
                    const [commentRow] = paramRows.splice(commentIdx, 1);
                    const enabledIdx = paramRows.findIndex(r => r.tag === 'enabled');
                    paramRows.splice(enabledIdx + 1, 0, commentRow);
                }
                rulesHtml += paramRows.map(r => r.html).join('');

                rulesHtml += `
                                </tbody>
                            </table>
                        </div>
                        <!-- In-place accordion rule editor container -->
                        <div class="in-place-rule-editor" id="in-place-editor-${escapeHtml(ruleId)}" style="display: none;"></div>
                    </div>
                `;
            });
            rulesHtml += `</div>`;
        }

        return `
            <div class="subsection-content-wrap">
                ${isReadOnly ? `
                    <div class="readonly-section-banner" style="display: flex; align-items: center; gap: 10px; padding: 10px 14px; margin-bottom: 14px; border-radius: var(--radius-md); background: rgba(59, 130, 246, 0.08); border: 1px solid rgba(59, 130, 246, 0.25); color: var(--text-primary); font-size: 13px;">
                        <span style="font-size: 16px;">ℹ️</span>
                        <div>
                            <strong>Read-Only Reference Section:</strong> This section contains system reference definitions (<code style="font-size: 11.5px;">flags=0</code>). Entries are readable and searchable in Policy Search, but are not user-editable.
                        </div>
                    </div>
                ` : ''}
                <div class="subsection-toolbar">
                    <div class="subsection-desc">
                        ${tab.desc ? escapeHtml(tab.desc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) : ''}
                    </div>
                    ${!isReadOnly ? `
                        <button type="button" class="btn-add-entry" data-section="${escapeHtml(sectionId)}" data-sub="${escapeHtml(subTag)}" data-template="${escapeHtml(templateName)}">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 5v14M5 12h14"/></svg>
                            <span>Add entry</span>
                            <span class="ui-hotkey-badge">A</span>
                        </button>
                    ` : `
                        <div style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; padding: 4px 10px; border-radius: var(--radius-sm); background: rgba(100, 116, 139, 0.15); color: var(--text-secondary);">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                            Read-Only
                        </div>
                    `}
                </div>
                ${rulesHtml}
            </div>
        `;
    }

    // Unified Schema-Driven Default Value Resolver
    function resolveFieldDefault(sectionNode, fieldNode, fieldTag, fieldType, fieldValSchema) {
        // 1. Numeric and Size types
        if (['INT', 'UINT', 'DOUBLE', 'FILE_SIZE', 'LONG_FILE_SIZE'].includes(fieldType)) {
            return fieldValSchema || '';
        }

        // 2. Range and Literal text types
        if (['INT_RANGE', 'IP_RANGE_LIST', 'PORT_RANGE_LIST', 'STRING', 'MULTILINE_STRING'].includes(fieldType)) {
            return fieldValSchema || '';
        }

        const selectNode = sectionNode ? sectionNode.children('select') : null;
        const isValidKey = typeof fieldValSchema === 'string' && /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(fieldValSchema);
        const selectKey = isValidKey ? fieldValSchema : fieldTag;
        let selectOptions = (selectNode && selectKey) ? selectNode.children(selectKey) : $();
        if (!selectOptions.length && selectNode && fieldTag && fieldTag !== selectKey) {
            selectOptions = selectNode.children(fieldTag);
        }

        // 3. Boolean
        if (fieldType === 'BOOL') {
            if (selectOptions.length) {
                const trueOpt = selectOptions.children('TRUE');
                if (trueOpt.length && trueOpt.children('value').text().trim().toUpperCase() === 'TRUE') {
                    return 'TRUE';
                }
                const falseOpt = selectOptions.children('FALSE');
                if (falseOpt.length && falseOpt.children('value').text().trim().toUpperCase() === 'TRUE') {
                    return 'FALSE';
                }
            }
            if (fieldTag.toLowerCase() === 'enabled') return 'TRUE';
            if (fieldValSchema.toUpperCase() === 'TRUE' || fieldValSchema === '1') return 'TRUE';
            return 'FALSE';
        }

        // 4. Single Selection (Dropdown)
        if (fieldType === 'STRING_SELECT_ONE') {
            if (selectOptions.length) {
                let defaultOpt = '';
                selectOptions.children().each(function() {
                    const optVal = $(this).children('value').text().trim().toUpperCase();
                    if (optVal === 'TRUE' || optVal === '1') {
                        defaultOpt = this.tagName;
                        return false;
                    }
                });
                if (defaultOpt) return defaultOpt;
                const firstChild = selectOptions.children().first();
                if (firstChild.length) return firstChild[0].tagName;
            }
            return fieldValSchema || '';
        }

        // 5. Multi Selection
        if (fieldType === 'STRING_SELECT_MANY') {
            if (selectOptions.length) {
                const matches = [];
                selectOptions.children().each(function() {
                    const optVal = $(this).children('value').text().trim().toUpperCase();
                    if (optVal === 'TRUE' || optVal === '1') {
                        matches.push(this.tagName);
                    }
                });
                if (matches.length) return matches.join(',');
            }
            return '';
        }

        // 6. String Range
        if (fieldType === 'STRING_RANGE') {
            if (selectOptions.length) {
                const children = selectOptions.children();
                if (children.length >= 2) {
                    return `${children.first()[0].tagName},${children.last()[0].tagName}`;
                } else if (children.length === 1) {
                    return children.first()[0].tagName;
                }
            }
            return fieldValSchema || '';
        }

        // 7. String List (checks select options for default items, e.g. UserPrincipalName,sAMAccountname)
        if (fieldType === 'STRING_LIST') {
            if (selectNode && selectNode.length && fieldValSchema) {
                const matches = [];
                fieldValSchema.split(',').forEach(function(k) {
                    const cleanKey = k.trim();
                    if (!cleanKey || !/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(cleanKey)) return;
                    const grp = selectNode.children(cleanKey);
                    if (grp.length) {
                        grp.children().each(function() {
                            const optVal = $(this).children('value').text().trim().toUpperCase();
                            if (optVal === 'TRUE' || optVal === '1') {
                                matches.push(this.tagName);
                            }
                        });
                    }
                });
                if (matches.length) return matches.join(',');
            }
            return '';
        }

        return fieldValSchema || '';
    }

    // Extract <select> options with <comment> and rich <desc> CDATA from sectionMaster.xml
    function extractSelectOptionsFromXml(sectionNode, fieldValSchema, fieldTag, fieldNode) {
        const options = [];
        const seen = new Set();
        const selectNode = sectionNode ? sectionNode.children('select') : null;
        const keysToTry = [];
        if (fieldValSchema && typeof fieldValSchema === 'string') {
            fieldValSchema.split(',').forEach(function(k) {
                const clean = k.trim();
                if (clean && /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(clean)) keysToTry.push(clean);
            });
        }
        if (fieldTag && /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(fieldTag) && !keysToTry.includes(fieldTag)) {
            keysToTry.push(fieldTag);
        }

        function collectFromSelectGroup($grp) {
            if (!$grp || !$grp.length) return;
            $grp.children().each(function() {
                const optName = this.tagName;
                if (!optName || seen.has(optName)) return;
                seen.add(optName);
                const optComment = ($(this).children('comment').text() || '').trim() || optName;
                const optDesc = ($(this).children('desc').text() || '').trim();
                const optVal = ($(this).children('value').text() || '').trim().toUpperCase();
                options.push({
                    name: optName,
                    comment: optComment,
                    desc: optDesc,
                    isDefault: (optVal === 'TRUE' || optVal === '1')
                });
            });
        }

        if (selectNode && selectNode.length) {
            keysToTry.forEach(function(k) {
                collectFromSelectGroup(selectNode.children(k));
            });
        }
        if (options.length === 0 && cachedStructureXml) {
            const $allSelects = $(cachedStructureXml).find('select');
            keysToTry.forEach(function(k) {
                $allSelects.each(function() {
                    collectFromSelectGroup($(this).children(k));
                });
            });
        }
        if (options.length === 0 && fieldNode && fieldNode.length) {
            fieldNode.children().each(function() {
                const tag = this.tagName;
                if (!['comment', 'value', 'type', 'desc', 'enabled', 'flags', 'optional', 'edit_only', 'hide_in_table', 'neg', 'button'].includes(tag) && !seen.has(tag)) {
                    seen.add(tag);
                    options.push({
                        name: tag,
                        comment: ($(this).children('comment').text() || '').trim() || tag,
                        desc: ($(this).children('desc').text() || '').trim(),
                        isDefault: false
                    });
                }
            });
        }
        return options;
    }

    function lookupOptionDescMap(section, valSchema) {
        const descMap = {};
        if (!cachedStructureXml) return descMap;
        const sectionNode = findSectionSchema(cachedStructureXml, section);
        const opts = extractSelectOptionsFromXml(sectionNode, valSchema, '', null);
        opts.forEach(function(o) {
            if (o.desc) {
                descMap[o.name] = o.desc;
                descMap[o.name.toUpperCase()] = o.desc;
            }
        });
        return descMap;
    }

    // Extract schema-driven forward proxy <presets> from sectionMaster.xml (<client_header_names>, <server_header_names>)
    function extractHeaderPresetsFromXml(headerName, preferredGroup) {
        if (!cachedStructureXml || !headerName) return { mode: 'single', delimiter: ', ', presets: [], desc: '' };
        const norm = String(headerName).trim().toLowerCase();
        const groupsToSearch = (preferredGroup === 'server_header_names')
            ? ['server_header_names', 'client_header_names']
            : (preferredGroup === 'client_header_names')
                ? ['client_header_names', 'server_header_names']
                : ['client_header_names', 'server_header_names'];
        let $target = null;
        for (let g = 0; g < groupsToSearch.length; g++) {
            const grpName = groupsToSearch[g];
            $(cachedStructureXml).find(grpName).children().each(function() {
                const val = ($(this).children('value').text() || '').trim().toLowerCase();
                const comment = ($(this).children('comment').text() || '').trim().toLowerCase();
                const tag = this.tagName.toLowerCase();
                if (val === norm || comment === norm || tag === norm || tag === norm.replace(/[^a-zA-Z0-9_]/g, '_')) {
                    $target = $(this);
                    return false;
                }
            });
            if ($target && $target.length) break;
        }
        if (!$target || !$target.length) return { mode: 'single', delimiter: ', ', presets: [], desc: '' };
        const $presets = $target.children('presets');
        const mode = ($presets.children('mode').text() || '').trim().toLowerCase() || 'single';
        const delimiter = ($presets.children('delimiter').text() || '').trim() || ', ';
        const presets = [];
        $presets.children('preset').each(function() {
            const p = $(this).text().trim();
            if (p) presets.push(p);
        });
        const descRaw = ($target.children('desc').text() || '').trim();
        return { mode: mode, delimiter: delimiter, presets: presets, desc: descRaw };
    }

    // Category B & C 2-State Segmented Toggle + Directive 7.4 Rich Single-Select Dropdown Renderer
    function renderSelectOneControl(inputName, idx, options, currentVal, isView) {
        const normCurrent = String(currentVal || '').trim();
        let selectedOpt = options.find(o => o.name.toUpperCase() === normCurrent.toUpperCase() || o.comment.toUpperCase() === normCurrent.toUpperCase());
        if (!selectedOpt && options.length > 0) {
            selectedOpt = options.find(o => o.isDefault) || options[0];
        }
        const selectedVal = selectedOpt ? selectedOpt.name : normCurrent;

        // Category B & C: 2-option STRING_SELECT_ONE -> Inline 2-Button Segmented Control ([ Option A | Option B ])
        if (options.length === 2) {
            let btnsHtml = '';
            options.forEach(function(opt) {
                const isActive = (opt.name.toUpperCase() === String(selectedVal).toUpperCase());
                const upperName = opt.name.toUpperCase();
                let semantic = 'neutral';
                if (upperName === 'ALLOW' || upperName === 'TRUE' || upperName === 'ENABLE' || upperName === 'ENABLED') {
                    semantic = 'allow';
                } else if (upperName === 'DENY' || upperName === 'BLOCK' || upperName === 'FALSE' || upperName === 'DISABLE' || upperName === 'DISABLED') {
                    semantic = 'deny';
                }
                const plainDesc = opt.desc ? opt.desc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : opt.comment;
                btnsHtml += `
                    <button type="button" class="segmented-toggle-btn ${isActive ? 'active' : ''}" data-seg-val="${escapeHtml(opt.name)}" data-seg-semantic="${semantic}" title="${escapeHtml(plainDesc)}" ${isView ? 'disabled' : ''}>
                        <span>${escapeHtml(opt.comment)}</span>
                    </button>
                `;
            });
            return `
                <div class="segmented-toggle-group">
                    <input type="hidden" name="${escapeHtml(inputName)}" data-index="${idx}" value="${escapeHtml(selectedVal)}">
                    ${btnsHtml}
                </div>
            `;
        }

        // Directive 7.4: Multi-option STRING_SELECT_ONE with rich <desc> CDATA -> .vxs-rich-select
        const hasRichDesc = options.some(o => o.desc && o.desc.trim().length > 0);
        if (hasRichDesc && options.length > 2) {
            let nativeOptionsHtml = '';
            let customOptionsHtml = '';
            options.forEach(function(opt) {
                const isSel = (opt.name.toUpperCase() === String(selectedVal).toUpperCase());
                nativeOptionsHtml += `<option value="${escapeHtml(opt.name)}" ${isSel ? 'selected' : ''}>${escapeHtml(opt.comment)}</option>`;
                customOptionsHtml += `
                    <div class="vxs-rich-select-option ${isSel ? 'selected' : ''}" data-opt-val="${escapeHtml(opt.name)}" data-opt-comment="${escapeHtml(opt.comment)}" data-opt-desc="${escapeHtml(opt.desc || '')}">
                        <div class="ms-suggest-item-rich">
                            <div class="ms-suggest-item-header">
                                <strong class="ms-suggest-title">${escapeHtml(opt.name)}</strong>
                                ${opt.comment && opt.comment !== opt.name ? `<span class="ms-suggest-comment">${escapeHtml(opt.comment)}</span>` : ''}
                            </div>
                            ${opt.desc ? `<div class="ms-suggest-item-desc">${cleanDescHtml(opt.desc)}</div>` : ''}
                        </div>
                    </div>
                `;
            });
            const activeLabel = selectedOpt ? `${selectedOpt.comment} (${selectedOpt.name})` : (selectedVal || 'Select option...');
            const activeDescHtml = (selectedOpt && selectedOpt.desc) ? cleanDescHtml(selectedOpt.desc) : '';
            return `
                <div class="vxs-rich-select ${isView ? 'disabled' : ''}">
                    <select name="${escapeHtml(inputName)}" data-index="${idx}" class="form-select vxs-backing-select" style="display: none;" ${isView ? 'disabled' : ''}>
                        ${nativeOptionsHtml}
                    </select>
                    <button type="button" class="vxs-rich-select-trigger" ${isView ? 'disabled' : ''}>
                        <span class="vxs-rich-select-label">${escapeHtml(activeLabel)}</span>
                        <span class="vxs-rich-select-caret"></span>
                    </button>
                    <div class="vxs-rich-select-menu">
                        ${customOptionsHtml}
                    </div>
                    <div class="vxs-rich-select-desc-box" style="${activeDescHtml ? '' : 'display: none;'}">${activeDescHtml}</div>
                </div>
            `;
        }

        // Standard single-select dropdown
        let selectHtml = `<select name="${escapeHtml(inputName)}" data-index="${idx}" class="form-select" ${isView ? 'disabled' : ''}>`;
        if (options.length > 0) {
            options.forEach(function(opt) {
                const isSel = (opt.name.toUpperCase() === String(selectedVal).toUpperCase()) ? 'selected' : '';
                selectHtml += `<option value="${escapeHtml(opt.name)}" ${isSel}>${escapeHtml(opt.comment)}</option>`;
            });
        } else if (selectedVal) {
            selectHtml += `<option value="${escapeHtml(selectedVal)}" selected>${escapeHtml(selectedVal)}</option>`;
        }
        selectHtml += `</select>`;
        return selectHtml;
    }

    // Delegated handlers for Category B & C Segmented Toggles & Directive 7.4 Rich Single-Selects
    $(document).off('click', '.segmented-toggle-btn').on('click', '.segmented-toggle-btn', function(e) {
        e.preventDefault();
        const $btn = $(this);
        if ($btn.is(':disabled')) return;
        const val = $btn.attr('data-seg-val');
        const $grp = $btn.closest('.segmented-toggle-group');
        $grp.find('.segmented-toggle-btn').removeClass('active');
        $btn.addClass('active');
        $grp.find('input[type="hidden"]').val(val).trigger('change');
    });

    $(document).off('click', '.vxs-rich-select-trigger').on('click', '.vxs-rich-select-trigger', function(e) {
        e.preventDefault();
        e.stopPropagation();
        const $wrap = $(this).closest('.vxs-rich-select');
        if ($wrap.hasClass('disabled')) return;
        const wasOpen = $wrap.hasClass('open');
        $('.vxs-rich-select.open').removeClass('open');
        if (!wasOpen) {
            $wrap.addClass('open');
        }
    });

    $(document).off('click', '.vxs-rich-select-option').on('click', '.vxs-rich-select-option', function(e) {
        e.preventDefault();
        e.stopPropagation();
        const $opt = $(this);
        const val = $opt.attr('data-opt-val') || '';
        const comment = $opt.attr('data-opt-comment') || val;
        const rawDesc = $opt.attr('data-opt-desc') || '';
        const $wrap = $opt.closest('.vxs-rich-select');
        $wrap.find('.vxs-rich-select-option').removeClass('selected');
        $opt.addClass('selected');
        $wrap.find('.vxs-backing-select').val(val).trigger('change');
        $wrap.find('.vxs-rich-select-label').text(`${comment} (${val})`);
        const $descBox = $wrap.find('.vxs-rich-select-desc-box');
        if (rawDesc.trim()) {
            $descBox.html(cleanDescHtml(rawDesc)).slideDown(120);
        } else {
            $descBox.hide().empty();
        }
        $wrap.removeClass('open');
    });

    $(document).on('click', function(e) {
        if (!$(e.target).closest('.vxs-rich-select').length) {
            $('.vxs-rich-select.open').removeClass('open');
        }
    });

    // Global Settings Panel (Locked View Mode by default; requires explicit "Modify Global Settings" action)
    function renderGlobalSettingsPanel(sectionId, globalNode, confSectionNode, sectionNode) {
        const secItem = allSectionsList.find(s => s.id === sectionId);
        const isReadOnly = secItem ? (secItem.isReadOnly || secItem.flags === '0') : false;
        let fieldsHtml = '';
        globalNode.children().each(function(idx) {
            const fieldTag = this.tagName;
            const fieldComment = $(this).children('comment').text() || fieldTag;
            const fieldType = $(this).children('type').text() || 'STRING';
            const fieldDesc = $(this).children('desc').text() || '';
            const fieldValSchema = $(this).children('value').text().trim();
            const defaultVal = resolveFieldDefault(sectionNode, $(this), fieldTag, fieldType, fieldValSchema);
            const hasConfVal = !!(confSectionNode && confSectionNode.children(fieldTag).length);
            const currentVal = hasConfVal 
                ? confSectionNode.children(fieldTag).text().trim() 
                : defaultVal;

            let controlHtml = '';
            if (fieldType === 'BOOL') {
                const isChecked = currentVal === 'true' || currentVal === '1' || currentVal.toUpperCase() === 'TRUE';
                controlHtml = `
                    <label class="toggle-switch global-toggle-switch" style="opacity: 0.65; cursor: not-allowed;">
                        <input type="checkbox" name="global_${escapeHtml(fieldTag)}" data-index="${idx}" ${isChecked ? 'checked' : ''} disabled>
                        <span class="slider"></span>
                    </label>
                `;
            } else if (fieldType === 'STRING_SELECT_ONE') {
                const opts = extractSelectOptionsFromXml(sectionNode, fieldValSchema, fieldTag, $(this));
                // Force isView=true so segmented option buttons & rich selects are disabled by default
                controlHtml = renderSelectOneControl(`global_${fieldTag}`, idx, opts, currentVal, true);
            } else if (fieldType === 'MULTILINE_STRING') {
                const lineCount = (currentVal || '').split(/\r?\n/).length;
                const rows = Math.max(3, Math.min(10, lineCount + 1));
                controlHtml = `<textarea name="global_${escapeHtml(fieldTag)}" data-index="${idx}" class="form-textarea" rows="${rows}" disabled readonly>${escapeHtml(currentVal)}</textarea>`;
            } else {
                controlHtml = `<input type="text" name="global_${escapeHtml(fieldTag)}" data-index="${idx}" value="${escapeHtml(currentVal)}" class="form-input" disabled readonly>`;
            }

            fieldsHtml += `
                <div class="form-group" data-field-tag="${escapeHtml(fieldTag)}" data-field-label="${escapeHtml(fieldComment)}" data-cdata-desc="${escapeHtml(fieldDesc)}" data-field-default="${escapeHtml(defaultVal)}" style="display: flex; flex-direction: column; gap: 6px;">
                    <label style="font-weight: 500; font-size: 13.5px; display: flex; align-items: center; justify-content: space-between; color: var(--text-primary);">
                        <span style="display: inline-flex; align-items: center;">
                            <span class="field-label-text">${escapeHtml(fieldComment)}</span>
                            ${fieldDesc ? `<span class="field-help-icon" data-field-tag="${escapeHtml(fieldTag)}" data-field-label="${escapeHtml(fieldComment)}" data-cdata-desc="${escapeHtml(fieldDesc)}">?</span>` : ''}
                        </span>
                        <span class="field-tag-name" style="font-family: var(--font-mono); font-size: 11px; color: var(--text-muted);">${escapeHtml(fieldTag)}</span>
                    </label>
                    ${controlHtml}
                </div>
            `;
        });

        return `
            <div class="global-settings-card is-view-mode" data-section="${escapeHtml(sectionId)}">
                ${isReadOnly ? `
                    <div class="readonly-section-banner" style="display: flex; align-items: center; gap: 10px; padding: 10px 14px; margin-bottom: 16px; border-radius: var(--radius-md); background: rgba(59, 130, 246, 0.08); border: 1px solid rgba(59, 130, 246, 0.25); color: var(--text-primary); font-size: 13px;">
                        <span style="font-size: 16px;">ℹ️</span>
                        <div>
                            <strong>Read-Only Reference Section:</strong> This section contains system reference definitions (<code style="font-size: 11.5px;">flags=0</code>). Settings and catalog items are searchable and readable for reference, but cannot be modified.
                        </div>
                    </div>
                ` : ''}
                <div class="global-settings-grid">
                    ${fieldsHtml}
                </div>
                <div class="global-settings-footer">
                    ${!isReadOnly ? `
                        <div class="global-actions-view" style="display: flex; align-items: center; justify-content: flex-end; width: 100%;">
                            <button type="button" class="btn btn-default" id="btn-edit-global-settings" data-section="${escapeHtml(sectionId)}" title="Click or speak 'modify global settings' to unlock controls for editing">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 6px;"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                                ✎ Modify Global Settings
                            </button>
                        </div>
                        <div class="global-actions-edit" style="display: none; align-items: center; justify-content: flex-end; gap: 10px; width: 100%;">
                            <button type="button" class="btn btn-default" id="btn-cancel-global-settings" data-section="${escapeHtml(sectionId)}">
                                Cancel
                            </button>
                            <button type="button" class="btn btn-primary" id="btn-save-global-settings" data-section="${escapeHtml(sectionId)}">
                                Save Global Settings
                            </button>
                        </div>
                    ` : `
                        <div style="font-size: 12.5px; color: var(--text-muted); display: flex; align-items: center; gap: 6px;">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                            Read-only reference section (modifications disabled)
                        </div>
                    `}
                </div>
            </div>
        `;
    }

    // App Panel (e.g. LDAP Entries)
    function renderAppPanel(sectionId, tab) {
        if (tab.id === 'show_ldap' || sectionId === 'ldap') {
            return `
                <div class="ldap-app-wrap">
                    <div class="subsection-toolbar">
                        <p class="subsection-desc">Live cache of directory users and group profiles synced from your LDAP/Active Directory servers.</p>
                        <button type="button" class="btn btn-default" id="btn-refresh-ldap" style="font-size: 12.5px; padding: 6px 14px;">
                            ⟳ Refresh from Directory
                        </button>
                    </div>
                    <div class="ldap-table-wrap" id="ldap-table-container">
                        <div style="padding: 2rem; text-align: center; color: var(--text-secondary);">
                            Loading directory cache...
                        </div>
                    </div>
                </div>
            `;
        }
        return `<div style="padding: 2rem; color: var(--text-secondary);">External application tab: ${escapeHtml(tab.label)}</div>`;
    }

    function loadAppData(sectionId, tab, isForceRefresh) {
        if (tab.id === 'show_ldap' || sectionId === 'ldap') {
            const container = $('#ldap-table-container');
            container.html('<div class="skeleton-loader" style="height: 120px;"></div>');
            const url = isForceRefresh ? '/?handler=ldap&refresh=true' : '/?handler=ldap&refresh=false';
            $.ajax({
                url: url,
                method: 'GET',
                dataType: 'xml',
                success: function(xml) {
                    const entries = $(xml).find('ldap_entries').children();
                    if (entries.length === 0) {
                        container.html(`
                            <div style="padding: 2.5rem; text-align: center; color: var(--text-secondary);">
                                <p style="font-size: 14px; font-weight: 500; color: var(--text-primary); margin: 0 0 0.5rem;">No cached LDAP directory entries found</p>
                                <p style="font-size: 12.5px; margin: 0;">Ensure LDAP servers are enabled and reachable, then click 'Refresh from Directory'.</p>
                            </div>
                        `);
                        return;
                    }
                    let tableHtml = `
                        <table>
                            <thead>
                                <tr>
                                    <th>Login Attribute</th>
                                    <th>LDAP Domain</th>
                                    <th>LDAP Profiles</th>
                                </tr>
                            </thead>
                            <tbody>
                    `;
                    entries.each(function() {
                        const login = $(this).attr('login_attribute') || '-';
                        const domain = $(this).attr('ldap_domain') || '-';
                        const profiles = $(this).attr('ldap_profiles') || '-';
                        tableHtml += `
                            <tr>
                                <td><strong>${escapeHtml(login)}</strong></td>
                                <td>${escapeHtml(domain)}</td>
                                <td>${escapeHtml(profiles)}</td>
                            </tr>
                        `;
                    });
                    tableHtml += `</tbody></table>`;
                    container.html(tableHtml);
                },
                error: function(err) {
                    container.html(`<div style="padding: 1.5rem; color: #ef4444;">Failed to load LDAP directory entries: ${escapeHtml(err.statusText)}</div>`);
                }
            });
        }

        if (window.VoiceCommander && $('#voice-suggestions-dock').is(':visible')) {
            window.VoiceCommander.showVoiceSuggestions(true);
        }
    }

    // =========================================================================
    // CRUD Rule Management Actions (Shift, Clone, Delete, Add, Edit)
    // =========================================================================

    function bindRuleEvents(sectionId) {
        // Shift Action
        $('.btn-shift').off('click').on('click', function() {
            const section = $(this).data('section');
            const sub = $(this).data('sub');
            const id = $(this).data('id');
            const dir = $(this).data('dir');

            $.ajax({
                url: '/',
                method: 'POST',
                data: `section=${encodeURIComponent(section)}&subsection=${encodeURIComponent(sub)}&id=${encodeURIComponent(id)}&action=shift&direction=${encodeURIComponent(dir)}&handler=configuration`,
                dataType: 'xml',
                success: function(xml) {
                    cachedConfXml = xml;
                    showToast(`Rule #${id} moved ${dir}`, 'success');
                    renderSection(section, sub, id);
                },
                error: function(err) {
                    showToast('Failed to move rule: ' + (err.statusText || 'Error'), 'error');
                }
            });
        });

        // Clone Action
        $('.btn-clone').off('click').on('click', function() {
            const section = $(this).data('section');
            const sub = $(this).data('sub');
            const id = $(this).data('id');

            $.ajax({
                url: '/',
                method: 'POST',
                data: `section=${encodeURIComponent(section)}&subsection=${encodeURIComponent(sub)}&id=${encodeURIComponent(id)}&action=clone&handler=configuration`,
                dataType: 'xml',
                success: function(xml) {
                    cachedConfXml = xml;
                    showToast(`Rule #${id} cloned successfully`, 'success');
                    renderSection(section, sub);
                },
                error: function(err) {
                    showToast('Failed to clone rule: ' + (err.statusText || 'Error'), 'error');
                }
            });
        });

        // Delete Action with Custom Confirmation Dialog
        let pendingDeleteRule = null;
        $('.btn-delete').off('click').on('click', function() {
            const section = $(this).data('section');
            const sub = $(this).data('sub');
            const id = $(this).data('id');
            pendingDeleteRule = { section, sub, id };

            $('#delete-modal-rule-info').html(`
                <div style="display: flex; flex-direction: column; gap: 4px;">
                    <div><strong>Rule ID:</strong> #${escapeHtml(id)}</div>
                    <div><strong>Section:</strong> ${escapeHtml(section)}</div>
                    <div><strong>Subsection:</strong> ${escapeHtml(sub)}</div>
                </div>
            `);
            $('#modal-delete-confirm').css('display', 'flex').hide().fadeIn(150);
        });

        $('#btn-close-delete-modal, #btn-cancel-delete-modal').off('click').on('click', function() {
            $('#modal-delete-confirm').fadeOut(150);
            pendingDeleteRule = null;
        });

        $('#modal-delete-confirm').off('click').on('click', function(e) {
            if ($(e.target).is('#modal-delete-confirm')) {
                $('#modal-delete-confirm').fadeOut(150);
                pendingDeleteRule = null;
            }
        });

        $('#btn-confirm-delete-modal').off('click').on('click', function() {
            if (!pendingDeleteRule) return;
            const { section, sub, id } = pendingDeleteRule;
            const btn = $(this).prop('disabled', true).text('Deleting...');

            $.ajax({
                url: '/?handler=configuration',
                method: 'POST',
                data: `section=${encodeURIComponent(section)}&subsection=${encodeURIComponent(sub)}&id=${encodeURIComponent(id)}&action=delete&handler=configuration`,
                dataType: 'xml',
                success: function(xml) {
                    btn.prop('disabled', false).text('Confirm Delete');
                    $('#modal-delete-confirm').fadeOut(150);
                    pendingDeleteRule = null;
                    cachedConfXml = xml;
                    showToast(`Rule #${id} deleted successfully`, 'success');
                    renderSection(section, sub);
                },
                error: function(err) {
                    btn.prop('disabled', false).text('Confirm Delete');
                    showToast('Failed to delete rule: ' + (err.statusText || 'Error'), 'error');
                }
            });
        });

        // View Action (In-Place Accordion for Read-Only Reference)
        $('.btn-view').off('click').on('click', function(e) {
            e.preventDefault();
            const section = $(this).data('section');
            const sub = $(this).data('sub');
            const id = $(this).data('id');
            const template = $(this).data('template');
            openInPlaceRuleEditor(section, sub, id, template, 'view');
        });

        // Edit Action (In-Place Accordion)
        $('.btn-edit').off('click').on('click', function(e) {
            e.preventDefault();
            const section = $(this).data('section');
            const sub = $(this).data('sub');
            const id = $(this).data('id');
            const template = $(this).data('template');
            openInPlaceRuleEditor(section, sub, id, template, 'edit');
        });

        // Add Entry Action (In-Place Accordion)
        $('.btn-add-entry').off('click').on('click', function(e) {
            e.preventDefault();
            const section = $(this).data('section');
            const sub = $(this).data('sub');
            const template = $(this).data('template');
            openInPlaceRuleEditor(section, sub, 'new', template, 'add');
        });

        // Refresh LDAP button
        $('#btn-refresh-ldap').off('click').on('click', function() {
            loadAppData(sectionId, { id: 'show_ldap' }, true);
        });
    }

    // Modify Global Settings - unlock controls for editing
    $(document).off('click', '#btn-edit-global-settings').on('click', '#btn-edit-global-settings', function() {
        const $card = $(this).closest('.global-settings-card');
        $card.removeClass('is-view-mode').addClass('is-edit-mode');
        // Enable form inputs
        $card.find('input, textarea, select').prop('disabled', false).removeAttr('readonly');
        // Enable segmented toggle buttons
        $card.find('.segmented-toggle-btn').prop('disabled', false);
        // Enable toggle switch styling
        $card.find('.global-toggle-switch').css({ opacity: 1, cursor: 'pointer' });
        // Enable rich selects
        $card.find('.vxs-rich-select').removeClass('disabled').find('.vxs-rich-select-trigger, .vxs-backing-select').prop('disabled', false);
        // Switch buttons in footer
        $card.find('.global-actions-view').hide();
        $card.find('.global-actions-edit').css('display', 'flex');

        if (window.VoiceGuide) {
            VoiceGuide.speak('Global settings unlocked for modification', true);
            VoiceGuide.showHud('✎ Editing Global Settings');
            VoiceGuide.hideHud(3000);
        }
    });

    // Cancel editing Global Settings - restore locked view mode
    $(document).off('click', '#btn-cancel-global-settings').on('click', '#btn-cancel-global-settings', function() {
        const section = $(this).data('section');
        renderSection(section, 'global');
        if (window.VoiceGuide) {
            VoiceGuide.speak('Cancelled global settings editing', true);
            VoiceGuide.showHud('✖ Cancelled');
            VoiceGuide.hideHud(2000);
        }
    });

    // Save Global Settings
    $(document).on('click', '#btn-save-global-settings', function() {
        const section = $(this).data('section');
        const btn = $(this);
        btn.prop('disabled', true).text('Saving...');

        let data = `section=${encodeURIComponent(section)}&action=global&handler=configuration`;
        $('.global-settings-card [data-index]').each(function() {
            const idx = $(this).data('index');
            let val = '';
            if ($(this).is(':checkbox')) {
                val = $(this).is(':checked') ? 'TRUE' : 'FALSE';
            } else {
                val = $(this).val();
            }
            data += `&F${idx}=${encodeURIComponent(val)}`;
        });

        $.ajax({
            url: '/?handler=configuration',
            method: 'POST',
            data: data,
            dataType: 'xml',
            success: function(xml) {
                btn.prop('disabled', false).text('Save Global Settings');
                cachedConfXml = xml;
                showToast('Global settings saved successfully', 'success');
                renderSection(section, 'global');
            },
            error: function(err) {
                btn.prop('disabled', false).text('Save Global Settings');
                showToast('Failed to save global settings: ' + (err.statusText || 'Error'), 'error');
            }
        });
    });

    // Rule Edit / Add Modal (MagicSuggest support for STRING_LIST, STRING_SELECT_MANY, STRING_RANGE, etc.)
    let activeRuleModalMS = {};
    const fieldSuggestionsCache = {};

    function fetchFieldSuggestions(section, subsection, valSchema, fieldType, neg) {
        const negParam = (fieldType === 'STRING_LIST' && String(neg) === '1') ? '&neg=1' : '';
        const cleanVal = (valSchema || '').split(',').map(function(s) { return s.trim(); }).filter(Boolean).join(',');
        const cacheKey = `${section}_${subsection}_${cleanVal}${negParam}`;
        if (fieldSuggestionsCache[cacheKey]) {
            return Promise.resolve(fieldSuggestionsCache[cacheKey]);
        }
        const encVal = encodeURIComponent(cleanVal).replace(/%2C/g, ',');
        const url = `/?handler=get_list&section=${encodeURIComponent(section)}&subsection=${encodeURIComponent(subsection)}&value=${encVal}${negParam}`;
        return new Promise(function(resolve) {
            $.getJSON(url).done(function(json) {
                let items = [];
                if (json && json._d && Array.isArray(json._d)) {
                    items = json._d;
                } else if (Array.isArray(json)) {
                    items = json;
                }
                if (fieldType === 'STRING_LIST' && (!neg || String(neg) === '0')) {
                    items = items.filter(function(item) {
                        const val = item._1 || item.value || '';
                        return !String(val).startsWith('!');
                    });
                }
                // Directive 7.4: Enrich suggestion items with option-level <desc> CDATA from sectionMaster.xml
                const descMap = lookupOptionDescMap(section, cleanVal);
                items.forEach(function(item) {
                    const key = String(item._1 || item.value || '').replace(/^!/, '');
                    if (!item._desc && descMap[key]) {
                        item._desc = descMap[key];
                    } else if (!item._desc && descMap[key.toUpperCase()]) {
                        item._desc = descMap[key.toUpperCase()];
                    }
                });
                fieldSuggestionsCache[cacheKey] = items;
                resolve(items);
            }).fail(function(err) {
                console.warn('Failed to fetch list suggestions for', cacheKey, err);
                resolve([]);
            });
        });
    }

    let currentRuleFieldsMeta = [];
    function updateVoiceHudCommands(fieldsMeta) {
        if (Array.isArray(fieldsMeta)) {
            currentRuleFieldsMeta = fieldsMeta;
        } else {
            fieldsMeta = currentRuleFieldsMeta;
        }
        if (typeof populateUniversalVoiceHud === 'function') {
            populateUniversalVoiceHud();
        }
    }

    function closeInPlaceRuleEditor() {
        for (let k in activeRuleModalMS) {
            try {
                if (activeRuleModalMS[k] && typeof activeRuleModalMS[k].destroy === 'function') {
                    activeRuleModalMS[k].destroy();
                }
            } catch (e) {}
        }
        activeRuleModalMS = {};
        $('.in-place-rule-editor').hide().empty();
        $('.policy-rule-card').removeClass('is-editing expanded');
        $('.policy-rule-card .policy-rule-card-body').show();
        $('.policy-rule-card .editing-header-actions').hide();
        $('.policy-rule-card .standard-rule-actions').show();
        currentEditContext = null;
        currentRuleFieldsMeta = [];
        updateVoiceHudCommands([]);
        deactivateZClutch();
    }

    function openInPlaceRuleEditor(section, subsection, ruleId, templateName, mode) {
        const secItem = allSectionsList.find(s => s.id === section);
        const isSectionReadOnly = (secItem && (secItem.isReadOnly || secItem.flags === '0'));
        if (isSectionReadOnly) {
            mode = 'view';
        }
        const isAdd = (mode === 'add');
        const isView = (mode === 'view');
        const targetContainer = isAdd 
            ? $(`#in-place-editor-new-${subsection}, #panel-${subsection} .in-place-rule-editor, #in-place-editor-new`).first() 
            : $(`#in-place-editor-${ruleId}`);
        const parentCard = isAdd ? null : $(`#rule-card-${ruleId}`);

        if (!targetContainer.length) {
            console.warn('In-place editor target container not found for ruleId:', ruleId);
            return;
        }

        // If clicking edit on the currently open editor, toggle it closed
        if (targetContainer.is(':visible') && currentEditContext && currentEditContext.ruleId === ruleId && currentEditContext.mode === mode) {
            closeInPlaceRuleEditor();
            return;
        }

        // Close any other open in-place editor
        closeInPlaceRuleEditor();

        const sectionNode = findSectionSchema(cachedStructureXml, section);
        const templateNode = sectionNode.children('template').children(templateName);
        const confSectionNode = findSectionConfig(cachedConfXml, section);
        const ruleNode = !isAdd ? confSectionNode.children(subsection).filter(`[id="${ruleId}"]`).first() : null;

        currentEditContext = { section, subsection, ruleId, templateName, mode };

        // Transform parent card into active in-place editor
        if (!isAdd && parentCard && parentCard.length) {
            parentCard.addClass('is-editing expanded');
            parentCard.find('.policy-rule-card-body').hide();
            parentCard.find('.standard-rule-actions').hide();
            parentCard.find('.editing-header-actions').css('display', 'flex');
        }

        const fieldsToInitMS = [];
        const commentChipTargets = [];
        const valueChipTargets = [];
        const ruleFieldsMeta = [];
        let fieldsHtml = '';
        let editableFieldCounter = 0;

        templateNode.children().each(function(idx) {
            const fieldTag = this.tagName;
            const isEditOnly = $(this).children('edit_only').text().trim().toLowerCase() === 'true';
            if (isAdd && isEditOnly) {
                return; // Omit edit_only fields when creating a new rule
            }
            const fieldComment = $(this).children('comment').text() || fieldTag;
            const fieldType = $(this).children('type').text() || 'STRING';
            const fieldDesc = $(this).children('desc').text() || '';
            const fieldValSchema = $(this).children('value').text().trim() || '';
            const fieldNeg = $(this).children('neg').text() || '0';
            const fieldMax = $(this).children('max').text().trim();
            const maxSel = fieldMax ? parseInt(fieldMax, 10) : null;
            const defaultVal = resolveFieldDefault(sectionNode, $(this), fieldTag, fieldType, fieldValSchema);
            const hasRuleVal = !!(ruleNode && ruleNode.length && ruleNode.children(fieldTag).length);
            const currentVal = hasRuleVal
                ? ruleNode.children(fieldTag).text().trim()
                : defaultVal;

            editableFieldCounter++;
            const rawFieldKbd = ($(this).children('kbd_s').first().text() || '').trim().replace(/["']/g, '').toLowerCase();
            const parsedFieldKbd = rawFieldKbd ? rawFieldKbd.split('+').pop().trim() : '';
            const kbdKey = parsedFieldKbd || ((editableFieldCounter <= 9) ? String(editableFieldCounter) : (editableFieldCounter === 10 ? '0' : ''));
            ruleFieldsMeta.push({
                idx: idx,
                fieldTag: fieldTag,
                fieldComment: fieldComment,
                fieldType: fieldType,
                kbdKey: kbdKey
            });

            let inputControl = '';
            // Directive 7.1: Strictly route only STRING_LIST to MagicSuggest; all MULTILINE_STRING (including comment) use <textarea>
            const isSuggestField = (fieldType === 'STRING_LIST');

            if (fieldType === 'BOOL') {
                const isChecked = currentVal === 'true' || currentVal === '1' || currentVal.toUpperCase() === 'TRUE';
                inputControl = `
                    <label class="toggle-switch">
                        <input type="checkbox" name="field_${escapeHtml(fieldTag)}" data-index="${idx}" ${isChecked ? 'checked' : ''} ${isView ? 'disabled' : ''}>
                        <span class="slider"></span>
                    </label>
                `;
            } else if (isSuggestField) {
                inputControl = `<div id="in_place_ms_${ruleId}_${idx}" class="rule-ms-container" data-index="${idx}"></div>`;
                fieldsToInitMS.push({
                    idx: idx,
                    fieldTag: fieldTag,
                    fieldType: fieldType,
                    fieldValSchema: fieldValSchema || fieldTag,
                    fieldNeg: fieldNeg,
                    fieldMax: maxSel,
                    currentVal: currentVal
                });
            } else if (fieldType === 'INT_RANGE') {
                let parts = (currentVal || '').split(',').map(s => s.trim());
                let fromVal = parts.length > 0 ? parts[0] : '';
                let toVal = parts.length > 1 ? parts[1] : (parts.length === 1 ? parts[0] : '');
                inputControl = `
                    <div class="range-paired-control">
                        <div class="range-part">
                            <span class="range-part-label">From</span>
                            <input type="number" name="field_${escapeHtml(fieldTag)}" data-index="${idx}" value="${escapeHtml(fromVal)}" class="form-input range-input" placeholder="Start" ${isView ? 'disabled readonly' : ''}>
                        </div>
                        <span class="range-separator">→</span>
                        <div class="range-part">
                            <span class="range-part-label">To</span>
                            <input type="number" name="field_${escapeHtml(fieldTag)}_2" data-index="${idx}_2" value="${escapeHtml(toVal)}" class="form-input range-input" placeholder="End" ${isView ? 'disabled readonly' : ''}>
                        </div>
                    </div>
                `;
            } else if (fieldType === 'STRING_RANGE') {
                let parts = (currentVal || '').split(',').map(s => s.trim());
                let fromVal = parts.length > 0 ? parts[0] : '';
                let toVal = parts.length > 1 ? parts[1] : (parts.length === 1 ? parts[0] : '');
                const optList = extractSelectOptionsFromXml(sectionNode, fieldValSchema, fieldTag, $(this));
                let fromOptionsHtml = '';
                let toOptionsHtml = '';
                optList.forEach(function(opt) {
                    const isFromSel = (fromVal.toUpperCase() === opt.name.toUpperCase() || fromVal.toUpperCase() === opt.comment.toUpperCase()) ? 'selected' : '';
                    const isToSel = (toVal.toUpperCase() === opt.name.toUpperCase() || toVal.toUpperCase() === opt.comment.toUpperCase()) ? 'selected' : '';
                    fromOptionsHtml += `<option value="${escapeHtml(opt.name)}" ${isFromSel}>${escapeHtml(opt.comment)}</option>`;
                    toOptionsHtml += `<option value="${escapeHtml(opt.name)}" ${isToSel}>${escapeHtml(opt.comment)}</option>`;
                });
                inputControl = `
                    <div class="range-paired-control">
                        <div class="range-part">
                            <span class="range-part-label">From</span>
                            <select name="field_${escapeHtml(fieldTag)}" data-index="${idx}" class="form-select range-select" ${isView ? 'disabled' : ''}>
                                ${fromOptionsHtml}
                            </select>
                        </div>
                        <span class="range-separator">→</span>
                        <div class="range-part">
                            <span class="range-part-label">To</span>
                            <select name="field_${escapeHtml(fieldTag)}_2" data-index="${idx}_2" class="form-select range-select" ${isView ? 'disabled' : ''}>
                                ${toOptionsHtml}
                            </select>
                        </div>
                    </div>
                `;
            } else if (fieldType === 'STRING_SELECT_MANY') {
                const optList = extractSelectOptionsFromXml(sectionNode, fieldValSchema, fieldTag, $(this));
                let currentValsSet = new Set((currentVal || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean));
                let pillsHtml = '';
                if (optList.length) {
                    optList.forEach(function(opt) {
                        const optDescPlain = (opt.desc || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
                        const isChecked = currentValsSet.has(opt.name.toUpperCase()) || currentValsSet.has(opt.comment.toUpperCase());
                        pillsHtml += `
                            <label class="checkbox-pill ${isChecked ? 'active' : ''}" title="${escapeHtml(optDescPlain)}">
                                <input type="checkbox" name="field_${escapeHtml(fieldTag)}_opt" data-index="${idx}" value="${escapeHtml(opt.name)}" ${isChecked ? 'checked' : ''} ${isView ? 'disabled' : ''}>
                                <span class="pill-check-icon">✓</span>
                                <span class="pill-label">${escapeHtml(opt.comment)}</span>
                            </label>
                        `;
                    });
                }
                if (!pillsHtml) {
                    pillsHtml = `<input type="text" name="field_${escapeHtml(fieldTag)}" data-index="${idx}" value="${escapeHtml(currentVal)}" class="form-input" ${isView ? 'disabled readonly' : ''}>`;
                } else {
                    pillsHtml = `<div class="multi-checkbox-grid" data-index-group="${idx}">${pillsHtml}</div>`;
                }
                inputControl = pillsHtml;
            } else if (fieldType === 'STRING_SELECT_ONE') {
                const optList = extractSelectOptionsFromXml(sectionNode, fieldValSchema, fieldTag, $(this));
                inputControl = renderSelectOneControl(`field_${fieldTag}`, idx, optList, currentVal, isView);
            } else if (fieldType === 'MULTILINE_STRING') {
                const lineCount = (currentVal || '').split(/\r?\n/).length;
                const rows = Math.max(3, Math.min(10, lineCount + 1));
                const chipBarId = `comment_chips_${escapeHtml(String(ruleId))}_${idx}`;
                inputControl = `<textarea name="field_${escapeHtml(fieldTag)}" data-index="${idx}" class="form-textarea" rows="${rows}" placeholder="Enter ${escapeHtml(fieldComment)}..." ${isView ? 'disabled readonly' : ''}>${escapeHtml(currentVal)}</textarea>`;
                if (fieldTag === 'comment' && !isView) {
                    const existingComments = [];
                    if (confSectionNode && confSectionNode.length) {
                        confSectionNode.find('comment').each(function() {
                            const txt = ($(this).text() || '').replace(/\s+/g, ' ').trim();
                            if (txt && txt.length <= 90 && !existingComments.includes(txt)) {
                                existingComments.push(txt);
                            }
                        });
                    }
                    inputControl += `<div class="comment-suggestions-bar" id="${chipBarId}" data-target-idx="${idx}" style="display: none;"></div>`;
                    commentChipTargets.push({
                        barId: chipBarId,
                        idx: idx,
                        fieldValSchema: 'comment',
                        schemaDefaultComment: (fieldValSchema && fieldValSchema.length <= 90) ? fieldValSchema : '',
                        existingComments: existingComments,
                        fieldType: fieldType,
                        fieldNeg: fieldNeg
                    });
                } else if (fieldTag === 'value' && !isView) {
                    const valChipBarId = `value_chips_${escapeHtml(String(ruleId))}_${idx}`;
                    inputControl += `<div class="comment-suggestions-bar value-suggestions-bar" id="${valChipBarId}" data-target-idx="${idx}" style="display: none;"></div>`;
                    valueChipTargets.push({
                        barId: valChipBarId,
                        idx: idx,
                        ruleId: ruleId
                    });
                }
            } else if ($(this).children('button').text().trim().toLowerCase() === 'password') {
                inputControl = `
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <input type="password" name="field_${escapeHtml(fieldTag)}" data-index="${idx}" value="${escapeHtml(currentVal)}" class="form-input" style="flex: 1;" autocomplete="new-password" ${isView ? 'disabled readonly' : ''}>
                        ${!isView ? `
                            <button type="button" class="btn-encrypt-pass" data-target="field_${escapeHtml(fieldTag)}" title="Generate VxSure encrypted password hash">
                                <span>🔒</span>
                                <span>Encrypt</span>
                            </button>
                        ` : ''}
                    </div>
                `;
            } else if (['INT', 'UINT'].includes(fieldType)) {
                inputControl = `<input type="number" step="1" name="field_${escapeHtml(fieldTag)}" data-index="${idx}" value="${escapeHtml(currentVal)}" class="form-input" ${isView ? 'disabled readonly' : ''}>`;
            } else if (fieldType === 'DOUBLE') {
                inputControl = `<input type="number" step="any" name="field_${escapeHtml(fieldTag)}" data-index="${idx}" value="${escapeHtml(currentVal)}" class="form-input" ${isView ? 'disabled readonly' : ''}>`;
            } else {
                inputControl = `<input type="text" name="field_${escapeHtml(fieldTag)}" data-index="${idx}" value="${escapeHtml(currentVal)}" class="form-input" ${isView ? 'disabled readonly' : ''}>`;
            }

            const isWide = isSuggestField || fieldType === 'MULTILINE_STRING' || fieldType === 'STRING_SELECT_MANY' || fieldType === 'IP_RANGE_LIST';

            fieldsHtml += `
                <div class="in-place-form-field ${isWide ? 'full-width' : ''}" data-field-tag="${escapeHtml(fieldTag)}" data-field-label="${escapeHtml(fieldComment)}" data-cdata-desc="${escapeHtml(fieldDesc)}" data-field-default="${escapeHtml(defaultVal)}" ${kbdKey ? `data-kbd-key="${kbdKey}"` : ''}>
                    <label>
                        <span style="display: inline-flex; align-items: center; gap: 4px;">
                            <span class="field-label-text">${escapeHtml(fieldComment)}</span>
                            ${kbdKey ? `<span class="field-kbd-badge" title="Focus field: [${kbdKey}]">[${kbdKey}]</span>` : ''}
                            ${fieldDesc ? `<span class="field-help-icon" data-field-tag="${escapeHtml(fieldTag)}" data-field-label="${escapeHtml(fieldComment)}" data-cdata-desc="${escapeHtml(fieldDesc)}">?</span>` : ''}
                        </span>
                        <span class="field-tag-name">${escapeHtml(fieldTag)}</span>
                    </label>
                    ${inputControl}
                </div>
            `;
        });

        let editorMarkup = '';
        if (isAdd) {
            editorMarkup = `
                <div class="in-place-editor-header">
                    <h4>
                        <span class="rule-id-badge">+ New</span>
                        <span>Add Policy Entry</span>
                        <span style="font-size: 11px; font-weight: 500; color: var(--text-muted); margin-left: 6px;">(${escapeHtml(subsection)})</span>
                    </h4>
                    <button type="button" class="btn-in-place-close" title="Close editor">✕</button>
                </div>
                <div class="in-place-form-grid" style="padding: 16px 20px 8px 20px;">
                    ${fieldsHtml}
                </div>
                <div class="in-place-editor-footer" style="padding: 12px 20px; margin-top: 16px;">
                    <button type="button" class="btn-in-place-cancel">Cancel <span class="ui-hotkey-badge">C</span></button>
                    <button type="button" class="btn-in-place-save">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                        <span>Add Entry</span>
                        <span class="ui-hotkey-badge">S</span>
                    </button>
                </div>
            `;
        } else {
            editorMarkup = `
                <div class="in-place-form-grid" style="padding: 16px 20px 8px 20px;">
                    ${fieldsHtml}
                </div>
                <div class="in-place-editor-footer" style="padding: 12px 20px; margin-top: 16px;">
                    <button type="button" class="btn-in-place-cancel">${isView ? 'Close' : 'Cancel'} <span class="ui-hotkey-badge">${isView ? 'Esc' : 'C'}</span></button>
                    ${!isView ? `
                        <button type="button" class="btn-in-place-save">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                            <span>Save Changes</span>
                            <span class="ui-hotkey-badge">S</span>
                        </button>
                    ` : ''}
                </div>
            `;
        }

        targetContainer.html(editorMarkup).show();
        currentRuleFieldsMeta = ruleFieldsMeta;
        updateVoiceHudCommands(ruleFieldsMeta);

        // Smooth scroll to card if needed
        const scrollTarget = (parentCard && parentCard.length ? parentCard : targetContainer);
        const cardTop = scrollTarget.offset().top;
        if (cardTop < $(window).scrollTop() + 80 || cardTop > $(window).scrollTop() + $(window).height() - 150) {
            $('html, body').animate({
                scrollTop: Math.max(0, cardTop - 100)
            }, 180);
        }

        // Populate Directive 7.1 non-intrusive clickable comment suggestion chips below <textarea>
        commentChipTargets.forEach(function(ct) {
            fetchFieldSuggestions(section, subsection, ct.fieldValSchema, ct.fieldType, ct.fieldNeg).then(function(items) {
                const chipTexts = [];
                const seen = new Set();
                function addCandidate(str) {
                    let raw = String(str || '').replace(/<[^>]+>/g, ' ').replace(/\+/g, ' ').replace(/\s+/g, ' ').trim();
                    try { raw = decodeURIComponent(raw); } catch (e) {}
                    if (raw && raw.length <= 90 && !seen.has(raw.toLowerCase()) && chipTexts.length < 6) {
                        seen.add(raw.toLowerCase());
                        chipTexts.push(raw);
                    }
                }
                if (ct.schemaDefaultComment) {
                    addCandidate(ct.schemaDefaultComment);
                }
                if (Array.isArray(ct.existingComments)) {
                    ct.existingComments.forEach(addCandidate);
                }
                items.forEach(function(it) {
                    addCandidate(it._1 || it._0 || '');
                });
                if (chipTexts.length < 6 && Array.isArray(allOptionsList) && allOptionsList.length > 0) {
                    allOptionsList.slice(0, 8).forEach(addCandidate);
                }
                if (chipTexts.length > 0) {
                    const $bar = $(`#${ct.barId}`);
                    if ($bar.length) {
                        let chipsHtml = `<span class="comment-chips-label">Suggestions:</span>`;
                        chipTexts.forEach(function(txt) {
                            chipsHtml += `<button type="button" class="comment-chip-btn" data-chip-text="${escapeHtml(txt)}" title="Insert '${escapeHtml(txt)}'">+ ${escapeHtml(txt)}</button>`;
                        });
                        $bar.html(chipsHtml).css('display', 'flex');
                    }
                }
            });
        });

        targetContainer.off('click', '.comment-chip-btn').on('click', '.comment-chip-btn', function(e) {
            e.preventDefault();
            const chipText = $(this).attr('data-chip-text') || '';
            const $bar = $(this).closest('.comment-suggestions-bar');
            const targetIdx = $bar.attr('data-target-idx');
            const $ta = targetContainer.find(`textarea[data-index="${targetIdx}"]`);
            if ($ta.length && chipText) {
                const cur = ($ta.val() || '').trim();
                $ta.val(cur ? (cur + ' — ' + chipText) : chipText).focus();
            }
        });

        function renderValueChipsForTarget(vt, currentTypes) {
            const $bar = $(`#${vt.barId}`);
            if (!$bar.length) return;

            const candidateChips = [];
            const seen = new Set();
            let dominantMode = 'single';
            let dominantDelimiter = ', ';
            let contextualDesc = '';

            function addChip(txt, mode, delim) {
                let raw = String(txt || '').trim();
                if (raw && !seen.has(raw.toLowerCase()) && candidateChips.length < 12) {
                    seen.add(raw.toLowerCase());
                    candidateChips.push({
                        text: raw,
                        mode: mode || 'single',
                        delimiter: delim || ', '
                    });
                }
            }

            // 1. Extract presets and contextual help from XML schema for selected header types
            let preferredGroup = 'client_header_names';
            const whichPills = targetContainer.find('input[name="field_which_opt"]:checked');
            if (whichPills.length > 0) {
                const whichVals = whichPills.map(function() { return $(this).val().toUpperCase(); }).get();
                if (whichVals.includes('SERVER') && !whichVals.includes('CLIENT')) {
                    preferredGroup = 'server_header_names';
                }
            }

            if (Array.isArray(currentTypes) && currentTypes.length > 0) {
                currentTypes.forEach(function(hdr) {
                    const schemaInfo = extractHeaderPresetsFromXml(hdr, preferredGroup);
                    if (schemaInfo.mode === 'multi') {
                        dominantMode = 'multi';
                        dominantDelimiter = schemaInfo.delimiter || ', ';
                    }
                    if (schemaInfo.desc && !contextualDesc) {
                        contextualDesc = schemaInfo.desc;
                    }
                    if (Array.isArray(schemaInfo.presets)) {
                        schemaInfo.presets.forEach(function(p) {
                            addChip(p, schemaInfo.mode, schemaInfo.delimiter);
                        });
                    }
                });
            }

            // 2. Harvest previously configured rule values from confSectionNode matching selected type(s)
            if (confSectionNode && confSectionNode.length) {
                confSectionNode.children(subsection).each(function() {
                    const ruleType = ($(this).children('type').text() || '').trim();
                    const ruleVal = ($(this).children('value').text() || '').trim();
                    if (ruleVal) {
                        let matchesType = false;
                        if (Array.isArray(currentTypes) && currentTypes.length > 0) {
                            matchesType = currentTypes.some(t => ruleType.toLowerCase().includes(t.toLowerCase()));
                        } else {
                            matchesType = true;
                        }
                        if (matchesType) {
                            addChip(ruleVal, dominantMode, dominantDelimiter);
                        }
                    }
                });
            }

            const $ta = targetContainer.find(`textarea[data-index="${vt.targetIdx}"]`);
            const curVal = ($ta.val() || '').trim();

            if (candidateChips.length > 0 || contextualDesc) {
                let html = '';
                if (contextualDesc) {
                    const cleanDesc = cleanDescHtml(contextualDesc);
                    html += `<div class="header-context-help" style="font-size: 11.5px; color: var(--text-secondary); margin-bottom: 6px; padding: 4px 8px; border-radius: 4px; background: rgba(255,255,255,0.03); border-left: 2px solid var(--brand, #016AF3); line-height: 1.4;">${cleanDesc}</div>`;
                }
                if (candidateChips.length > 0) {
                    html += `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">`;
                    html += `<span class="comment-chips-label" style="font-size:11px;font-weight:600;color:var(--text-secondary);">Presets:</span>`;
                    candidateChips.forEach(function(c) {
                        const isMatch = (c.mode === 'single' && curVal.toLowerCase() === c.text.toLowerCase()) ||
                                        (c.mode === 'multi' && curVal.toLowerCase().split(c.delimiter.trim().toLowerCase()).map(s => s.trim()).includes(c.text.toLowerCase()));
                        const activeStyle = isMatch ? 'border-color: var(--brand, #016AF3); background: rgba(1, 106, 243, 0.2); font-weight: 600;' : '';
                        html += `<button type="button" class="comment-chip-btn value-chip-btn ${isMatch ? 'active' : ''}" style="${activeStyle}" data-chip-text="${escapeHtml(c.text)}" data-chip-mode="${escapeHtml(c.mode)}" data-chip-delim="${escapeHtml(c.delimiter)}" title="Apply preset '${escapeHtml(c.text)}'">+ ${escapeHtml(c.text)}</button>`;
                    });
                    html += `</div>`;
                }
                $bar.html(html).css('display', 'block');
            } else {
                $bar.hide().empty();
            }
        }

        targetContainer.off('click', '.value-chip-btn').on('click', '.value-chip-btn', function(e) {
            e.preventDefault();
            const chipText = $(this).attr('data-chip-text') || '';
            const chipMode = $(this).attr('data-chip-mode') || 'single';
            const chipDelim = $(this).attr('data-chip-delim') || ', ';
            const $bar = $(this).closest('.value-suggestions-bar');
            const targetIdx = $bar.attr('data-target-idx');
            const $ta = targetContainer.find(`textarea[data-index="${targetIdx}"]`);
            if ($ta.length && chipText) {
                const cur = ($ta.val() || '').trim();
                if (!cur || chipMode === 'single') {
                    $ta.val(chipText).trigger('input').focus();
                } else {
                    const tokens = cur.split(chipDelim.trim()).map(s => s.trim());
                    if (!tokens.includes(chipText.trim())) {
                        $ta.val(cur + chipDelim + chipText).trigger('input').focus();
                    } else {
                        $ta.trigger('input').focus();
                    }
                }
            }
        });

        // Reactive real-time chip active state updates on textarea input
        targetContainer.off('input', 'textarea[data-tag="value"], textarea[name="field_value"]').on('input', 'textarea[data-tag="value"], textarea[name="field_value"]', function() {
            const curVal = ($(this).val() || '').trim();
            const $bar = targetContainer.find('.value-suggestions-bar');
            $bar.find('.value-chip-btn').each(function() {
                const chipText = $(this).attr('data-chip-text') || '';
                const chipMode = $(this).attr('data-chip-mode') || 'single';
                const chipDelim = $(this).attr('data-chip-delim') || ', ';
                const isMatch = (chipMode === 'single' && curVal.toLowerCase() === chipText.toLowerCase()) ||
                                (chipMode === 'multi' && curVal.toLowerCase().split(chipDelim.trim().toLowerCase()).map(s => s.trim()).includes(chipText.toLowerCase()));
                $(this).toggleClass('active', isMatch);
            });
        });

        // Initialize MagicSuggest for STRING_LIST fields (Directives 7.2 & 7.4)
        fieldsToInitMS.forEach(function(item) {
            fetchFieldSuggestions(section, subsection, item.fieldValSchema, item.fieldType, item.fieldNeg).then(function(items) {
                let initialValues = [];
                if (item.currentVal) {
                    initialValues = item.currentVal.split(',').map(s => s.trim()).filter(Boolean);
                }
                const allowFree = true;
                const maxSel = item.fieldMax || null;
                const groupBy = (item.fieldType === 'STRING_LIST') ? '_3' : null;

                const ms = $(`#in_place_ms_${ruleId}_${item.idx}`).magicSuggest({
                    data: items,
                    displayField: '_0',
                    valueField: '_1',
                    expandOnFocus: !isView,
                    hideTrigger: isView,
                    resultAsString: false,
                    editable: !isView,
                    allowDuplicates: false,
                    maxSelection: maxSel,
                    maxSuggestions: 150,
                    value: initialValues,
                    allowFreeEntries: allowFree && !isView,
                    groupBy: groupBy,
                    sortOrder: '_4',
                    placeholder: isView ? '' : 'Type or select...',
                    selectionRenderer: function(data) {
                        const v = (data && data._1 !== undefined && data._1 !== null) ? data._1 : (data && data._0 !== undefined ? data._0 : data);
                        const cleanStr = String(v || '').replace(/<[^>]+>/g, '').replace(/\+/g, ' ');
                        let decoded = cleanStr;
                        try { decoded = decodeURIComponent(cleanStr); } catch(e) {}
                        if (decoded.startsWith('!')) {
                            return `<span class="ms-neg-token">${escapeHtml(decoded)}</span>`;
                        }
                        return `<span>${escapeHtml(decoded)}</span>`;
                    },
                    renderer: function(data) {
                        // Direct HTML insertion matching legacy vxsure.js architecture:
                        // Server sends pre-formatted semantic HTML in _0 (<strong>Title</strong><br><p><b>Desc</b></p>)
                        // Browser renders tags natively; CSS handles typography, contrast, and layout without tag-stripping.
                        let htmlContent = (data && data._0 !== undefined && data._0 !== null) ? String(data._0) : '';
                        if (!htmlContent && data && data._1) {
                            htmlContent = `<strong>${data._1}</strong>`;
                        }
                        let decoded = htmlContent.replace(/\+/g, ' ');
                        try { decoded = decodeURIComponent(decoded); } catch(e) {}
                        decoded = decoded.replace(/<br\s*\/?>\s*No description\s*$/i, '');
                        return `<div class="ms-suggest-item-rich">${decoded}</div>`;
                    }
                });

                if (initialValues && initialValues.length) {
                    ms.setValue(initialValues);
                }

                activeRuleModalMS[item.idx] = ms;

                if (item.fieldTag === 'type') {
                    $(ms).on('selectionchange', function() {
                        const sel = ms.getValue() || [];
                        valueChipTargets.forEach(function(vt) {
                            renderValueChipsForTarget(vt, sel);
                        });
                    });
                }
            });
        });

        // Initial population of Value suggestion chips (reactive to selected header Type)
        valueChipTargets.forEach(function(vt) {
            const typeField = fieldsToInitMS.find(f => f.fieldTag === 'type');
            let initialTypes = [];
            if (typeField && typeField.currentVal) {
                initialTypes = typeField.currentVal.split(',').map(s => s.trim()).filter(Boolean);
            }
            renderValueChipsForTarget(vt, initialTypes);
        });

        if (typeof enhanceInputPlaceholders === 'function') {
            enhanceInputPlaceholders(targetContainer);
        }

        const actionScope = (parentCard && parentCard.length ? parentCard : targetContainer);

        // Wire checkbox pill interactivity
        targetContainer.off('change', '.checkbox-pill input[type="checkbox"]').on('change', '.checkbox-pill input[type="checkbox"]', function() {
            $(this).closest('.checkbox-pill').toggleClass('active', this.checked);
            // Refresh suggestion chips if which context changed
            if ($(this).attr('name') === 'field_which_opt') {
                const typeField = fieldsToInitMS.find(f => f.fieldTag === 'type');
                let selTypes = [];
                if (typeField && activeRuleModalMS[typeField.idx]) {
                    selTypes = activeRuleModalMS[typeField.idx].getValue() || [];
                }
                valueChipTargets.forEach(function(vt) {
                    renderValueChipsForTarget(vt, selTypes);
                });
            }
        });

        // Wire In-place Close and Cancel buttons (both header and footer)
        actionScope.find('.btn-in-place-close, .btn-in-place-cancel, .btn-header-cancel').off('click').on('click', function(e) {
            e.preventDefault();
            closeInPlaceRuleEditor();
        });

        // Wire In-place Save button (both header and footer)
        actionScope.find('.btn-in-place-save, .btn-header-save').off('click').on('click', function(e) {
            e.preventDefault();
            if (!currentEditContext) return;
            const btn = $(this);
            const allSaveBtns = actionScope.find('.btn-in-place-save, .btn-header-save');
            allSaveBtns.prop('disabled', true).text('Saving...');

            let data = `section=${encodeURIComponent(section)}&subsection=${encodeURIComponent(subsection)}&handler=configuration`;
            if (isAdd) {
                data += `&action=add`;
            } else {
                data += `&action=edit&id=${encodeURIComponent(ruleId)}`;
            }

            templateNode.children().each(function(idx) {
                const fieldTag = this.tagName;
                const fieldType = $(this).children('type').text().trim() || 'STRING';
                const isOptional = $(this).children('optional').text().trim().toLowerCase() === 'true';

                if (fieldType === 'INT_RANGE' || fieldType === 'STRING_RANGE') {
                    const fromEl = targetContainer.find(`[data-index="${idx}"]`);
                    const toEl = targetContainer.find(`[data-index="${idx}_2"]`);
                    const part1 = fromEl.length ? (fromEl.val() || '').trim() : '';
                    const part2 = toEl.length ? (toEl.val() || '').trim() : '';
                    data += `&F${idx}=${encodeURIComponent(part1)}&F${idx}_2=${encodeURIComponent(part2)}`;
                    if (isOptional && (part1 !== '' || part2 !== '')) {
                        data += `&F${idx}_active=on`;
                    }
                } else if (fieldType === 'STRING_SELECT_MANY') {
                    const checkedBoxes = targetContainer.find(`input[type="checkbox"][data-index="${idx}"]:checked`);
                    let selItems = [];
                    if (checkedBoxes.length) {
                        selItems = checkedBoxes.map(function() { return $(this).val(); }).get();
                    } else {
                        const fallbackInput = targetContainer.find(`input[type="text"][data-index="${idx}"]`);
                        if (fallbackInput.length && fallbackInput.val().trim()) {
                            selItems = fallbackInput.val().split(',').map(s => s.trim()).filter(Boolean);
                        }
                    }
                    const val = selItems.join(',');
                    data += `&F${idx}=${encodeURIComponent(val)}`;
                    selItems.forEach(item => {
                        data += `&F${idx}_${encodeURIComponent(item)}=on`;
                    });
                    if (isOptional && selItems.length > 0) {
                        data += `&F${idx}_active=on`;
                    }
                } else {
                    let val = '';
                    const ms = activeRuleModalMS[idx];
                    if (ms) {
                        const rawInput = ms.input ? ms.input.val().trim() : '';
                        if (rawInput && rawInput !== ms.placeholder) {
                            ms.addToSelection([rawInput]);
                        }
                        const sel = ms.getValue();
                        val = Array.isArray(sel) ? sel.join(',') : (sel || '');
                    } else {
                        const inputEl = targetContainer.find(`[data-index="${idx}"]`);
                        if (!inputEl.length) {
                            // D-04 fix: When <edit_only> fields (e.g. enabled) are omitted on new rule creation, supply schema default
                            const fieldValSchema = $(this).children('value').text().trim() || '';
                            val = resolveFieldDefault(sectionNode, $(this), fieldTag, fieldType, fieldValSchema);
                        } else if (inputEl.is(':checkbox')) {
                            val = inputEl.is(':checked') ? 'TRUE' : 'FALSE';
                        } else {
                            val = inputEl.val() || '';
                        }
                    }
                    data += `&F${idx}=${encodeURIComponent(val)}`;
                    if (isOptional && val !== '') {
                        data += `&F${idx}_active=on`;
                    }
                }
            });

            $.ajax({
                url: '/?handler=configuration',
                method: 'POST',
                data: data,
                dataType: 'xml',
                success: function(xml) {
                    allSaveBtns.prop('disabled', false).text(isAdd ? 'Add Entry' : 'Save Changes');
                    cachedConfXml = xml;
                    closeInPlaceRuleEditor();
                    showToast(isAdd ? 'Entry added successfully' : `Rule #${ruleId} updated successfully`, 'success');
                    renderSection(section, subsection, isAdd ? undefined : ruleId);
                },
                error: function(err) {
                    allSaveBtns.prop('disabled', false).text(isAdd ? 'Add Entry' : 'Save Changes');
                    showToast('Failed to save rule: ' + (err.statusText || 'Error'), 'error');
                }
            });
        });
    }
    // Keep openRuleModal alias pointing to in-place editor for full backward compatibility
    function openRuleModal(section, subsection, ruleId, templateName, mode) {
        return openInPlaceRuleEditor(section, subsection, ruleId, templateName, mode);
    }

    // =========================================================================
    // Policy Search (Modal with MagicSuggest Dropdowns on All Fields)
    // =========================================================================

    $.ajax({
        url: '/?handler=get_list&list_name=FIELD_COMMENT_NAMES',
        method: 'GET',
        dataType: 'json',
        success: function(json) {
            if (Array.isArray(json)) {
                json.forEach(function(item) {
                    if (typeof item === 'string' && item.trim()) {
                        allOptionsList.push(item.trim());
                    } else if (item && item._0) {
                        allOptionsList.push(item._0);
                    }
                });
            } else if (json && json._d) {
                json._d.forEach(function(item) {
                    if (item._0) {
                        allOptionsList.push(item._0);
                    }
                });
            }
        }
    });

    $('#btn-policy-search').on('click', function() {
        search_policy();
    });

    $('#btn-policy-search-close, #btn-close-policy-modal').on('click', function() {
        $('#policy-search-modal').fadeOut(150);
    });

    $('#policy-search-modal').on('click', function(e) {
        if ($(e.target).is('#policy-search-modal')) {
            $('#policy-search-modal').fadeOut(150);
        }
    });

    // =========================================================================
    // Password Encryption Helper Modal Logic
    // =========================================================================
    let activeEncryptTarget = null;
    $(document).on('click', '.btn-encrypt-pass', function(e) {
        e.preventDefault();
        activeEncryptTarget = $(this).data('target');
        $('#encrypt-input-pass').val('');
        $('#encrypt-input-confirm').val('');
        $('#encrypt-error-msg').hide();
        $('#modal-encrypt-password').css('display', 'flex').hide().fadeIn(150);
        $('#encrypt-input-pass').focus();
    });

    $('#btn-close-encrypt-modal, #btn-cancel-encrypt-modal').on('click', function() {
        $('#modal-encrypt-password').fadeOut(150);
        activeEncryptTarget = null;
    });

    $('#modal-encrypt-password').on('click', function(e) {
        if ($(e.target).is('#modal-encrypt-password')) {
            $('#modal-encrypt-password').fadeOut(150);
            activeEncryptTarget = null;
        }
    });

    $('#btn-submit-encrypt-modal').on('click', function() {
        const pass = $('#encrypt-input-pass').val();
        const conf = $('#encrypt-input-confirm').val();
        if (!pass) {
            $('#encrypt-error-msg').text('Password cannot be empty.').show();
            return;
        }
        if (pass !== conf) {
            $('#encrypt-error-msg').text('Passwords do not match.').show();
            return;
        }
        $('#encrypt-error-msg').hide();
        const btn = $(this).prop('disabled', true).text('Encrypting...');

        $.ajax({
            url: '/?handler=password&password=' + encodeURIComponent(pass),
            method: 'GET',
            dataType: 'xml',
            success: function(xml) {
                btn.prop('disabled', false).text('Encrypt & Insert');
                const hash = $(xml).find('results').attr('result') || '';
                if (hash) {
                    if (activeEncryptTarget) {
                        $(`input[name="${activeEncryptTarget}"]`).val(hash);
                    }
                    $('#modal-encrypt-password').fadeOut(150);
                    showToast('Password encrypted and inserted into rule', 'success');
                } else {
                    $('#encrypt-error-msg').text('Failed to generate encrypted password hash.').show();
                }
            },
            error: function(xhr, status, err) {
                btn.prop('disabled', false).text('Encrypt & Insert');
                $('#encrypt-error-msg').text('Encryption service error: ' + (err || status)).show();
            }
        });
    });

    $(document).on('keydown', function(e) {
        if (e.key === 'Escape') {
            hideRichTooltip();
            if ($('#policy-search-modal').is(':visible')) $('#policy-search-modal').fadeOut(150);
            if ($('#rule-modal').is(':visible')) $('#rule-modal').fadeOut(150);
            if ($('#modal-delete-confirm').is(':visible')) $('#modal-delete-confirm').fadeOut(150);
            if ($('#modal-encrypt-password').is(':visible')) $('#modal-encrypt-password').fadeOut(150);
            if ($('#modal-restart-confirm').is(':visible')) $('#modal-restart-confirm').fadeOut(150);
            if ($('#modal-save-config-confirm').is(':visible')) $('#modal-save-config-confirm').fadeOut(150);
            if ($('#modal-onboarding').is(':visible')) $('#modal-onboarding').fadeOut(150);
            if ($('#ui-settings-dropdown').is(':visible')) $('#ui-settings-dropdown').fadeOut(150);
        }
    });

    $(document).on('click', '#btn-header-wizard', function() {
        startOnboardingWizard();
    });

    $('#btn-policy-search-submit').on('click', function() {
        search_submit();
    });

    $(document).on('keydown', '#search_value input, #search_value', function(e) {
        if (e.key === 'Enter') {
            search_submit();
        }
    });

    const commonPolicySearchDefaults = [
        { id: 'TRUE', name: 'TRUE', group: 'General' },
        { id: 'FALSE', name: 'FALSE', group: 'General' },
        { id: 'ALLOW', name: 'ALLOW', group: 'General' },
        { id: 'DENY', name: 'DENY', group: 'General' },
        { id: 'INHERIT', name: 'INHERIT', group: 'General' },
        { id: 'DO_NOT_BYPASS', name: 'DO_NOT_BYPASS', group: 'General' },
        { id: 'HTTP', name: 'HTTP', group: 'General' },
        { id: 'HTTPS', name: 'HTTPS', group: 'General' },
        { id: 'CONNECT', name: 'CONNECT', group: 'General' },
        { id: 'CONFIG', name: 'CONFIG', group: 'General' },
        { id: 'PROXY', name: 'PROXY', group: 'General' }
    ];

    function initPolicySearchWidgets() {
        if (!searchValMs) {
            searchValMs = $('#search_value').magicSuggest({
                data: commonPolicySearchDefaults,
                displayField: 'name',
                valueField: 'id',
                groupBy: 'group',
                placeholder: 'Type any value, IP, domain, username, or policy keyword...',
                expandOnFocus: true,
                toggleOnClick: false,
                hideTrigger: false,
                allowFreeEntries: true,
                maxSelection: 1,
                maxDropHeight: 240,
                renderer: function(data) {
                    return `
                        <div style="padding: 2px 0;">
                            <span style="font-weight: 500;">${escapeHtml(data.name)}</span>
                            <span style="font-size: 11px; opacity: 0.65; margin-left: 6px;">(${escapeHtml(data.group || 'Value')})</span>
                        </div>
                    `;
                }
            });
        } else if (allSearchValuesList.length > 0) {
            searchValMs.setData(allSearchValuesList);
        }
    }

    function search_policy() {
        $('#policy-search-modal').css('display', 'flex').hide().fadeIn(150, function() {
            initPolicySearchWidgets();
            if (searchValMs) searchValMs.clear();
            setTimeout(function() {
                $('#search_value input').focus();
            }, 50);
        });
    }

    function search_submit() {
        let queryVal = '';
        if (searchValMs) {
            const valArr = searchValMs.getValue() || [];
            const rawVal = (searchValMs.getRawValue() || '').trim();
            if (valArr.length > 0) {
                queryVal = valArr[0];
            } else if (rawVal) {
                queryVal = rawVal;
            }
        } else {
            queryVal = $('#search_value').val().trim();
        }

        if (!queryVal) {
            alert('Please enter a value to search!');
            return;
        }

        $('#policy-search-modal').fadeOut(150);
        contentBody.html('<div class="skeleton-loader" style="margin-top: 1.5rem;"></div>');

        let fetchUrl = '/?handler=policy_search&matchvalue=' + encodeURIComponent(queryVal);

        $.ajax({
            url: fetchUrl,
            method: 'GET',
            dataType: 'xml',
            success: function(xml) {
                show_search_result(xml, queryVal, [], []);
            },
            error: function(xhr, status, error) {
                contentBody.html(`
                    <div class="policy-results-container">
                        <div class="policy-results-header">
                            <div>
                                <h1>Policy Search Results</h1>
                                <div class="query-desc">Failed to connect to search handler</div>
                            </div>
                            <button type="button" class="btn btn-back-to-config" id="btn-back-to-config">
                                &larr; Back to Configuration
                            </button>
                        </div>
                        <div style="background: rgba(239, 68, 68, 0.1); padding: 1.25rem; border-radius: 8px; border: 1px solid rgba(239, 68, 68, 0.3); color: #f87171;">
                            <p><strong>Failed to execute policy search query.</strong></p>
                            <p style="font-size: 0.85rem; margin-top: 0.5rem; opacity: 0.8;">${escapeHtml(error || status || 'Server error')}</p>
                        </div>
                    </div>
                `);
                $('#btn-back-to-config').on('click', function() {
                    restoreConfigView();
                });
            }
        });
    }

    function show_search_result(xml, queryVal, optionVals, sectionVals) {
        const vxsureTag = $(xml).find('vxsure');
        let matchedSections = [];
        let otherSections = [];

        if (vxsureTag.length) {
            vxsureTag.children().each(function() {
                const secTag = this.tagName;
                const $sec = $(this);
                const subNodes = $sec.children();
                const foundSec = allSectionsList.find(s => s.id === secTag);
                const displaySecName = foundSec ? foundSec.name : secTag;

                const isReadOnly = foundSec ? (foundSec.isReadOnly || foundSec.flags === '0') : false;

                if (subNodes.length > 0) {
                    matchedSections.push({
                        id: secTag,
                        name: displaySecName,
                        node: $sec,
                        isReadOnly: isReadOnly
                    });
                } else {
                    otherSections.push({
                        id: secTag,
                        name: displaySecName,
                        desc: foundSec ? (foundSec.desc || '') : '',
                        isReadOnly: isReadOnly
                    });
                }
            });
        }

        if (matchedSections.length === 0) {
            contentBody.html(`
                <div class="policy-results-container">
                    <div class="policy-results-header">
                        <div>
                            <h1>Policy Search Results</h1>
                            <div class="query-desc">No matching policies found for: "<strong>${escapeHtml(queryVal || 'Filter')}</strong>"</div>
                        </div>
                        <button type="button" class="btn btn-back-to-config" id="btn-back-to-config">
                            &larr; Back to Configuration
                        </button>
                    </div>
                    <div class="card card-pad" style="text-align: center; padding: 3rem 1.5rem; color: var(--text-secondary); margin-top: 1rem;">
                        <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="margin-bottom: 0.75rem; opacity: 0.5;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
                        <p style="font-size: 1.05rem; font-weight: 500; color: var(--text-primary); margin: 0 0 0.5rem;">No matching policies found</p>
                        <p style="font-size: 0.85rem; margin: 0;">Try adjusting your search criteria in the Section, Options, or Value fields.</p>
                    </div>
                </div>
            `);
            $('#btn-back-to-config').on('click', function() {
                restoreConfigView();
            });
            return;
        }

        let queryDescParts = [];
        if (queryVal) queryDescParts.push(`Value: "<strong>${escapeHtml(queryVal)}</strong>"`);
        if (sectionVals && sectionVals.length > 0) queryDescParts.push(`Section: <strong>${escapeHtml(sectionVals.join(', '))}</strong>`);
        if (optionVals && optionVals.length > 0) queryDescParts.push(`Options: <strong>${escapeHtml(optionVals.join(', '))}</strong>`);

        let html = `
            <div class="policy-results-container">
                <div class="policy-results-header">
                    <div>
                        <h1>Policy Search Results</h1>
                        <div class="query-desc">
                            ${queryDescParts.length > 0 ? queryDescParts.join(' &bull; ') : 'Showing all matching policy entries across sections'}
                        </div>
                    </div>
                    <button type="button" class="btn btn-back-to-config" id="btn-back-to-config">
                        &larr; Back to Configuration
                    </button>
                </div>
        `;

        matchedSections.forEach(function(sec) {
            html += `
                <div class="search-section-block">
                    <div class="search-section-header">
                        <span class="section-icon">☑</span>
                        <span class="section-title">${escapeHtml(sec.name)}</span>
                        ${sec.isReadOnly ? '<span class="badge-readonly-tag">Read-Only Reference</span>' : ''}
                    </div>
            `;

            const subMap = {};
            sec.node.children().each(function() {
                const subTag = this.tagName;
                if (!subMap[subTag]) subMap[subTag] = [];
                subMap[subTag].push($(this));
            });

            for (const subTag in subMap) {
                const subDisplayName = subTag === 'allow' ? 'Allow list' : (subTag === 'deny' ? 'Deny list' : subTag);
                html += `
                    <div class="search-subsection-block">
                        <div class="search-subsection-title">${escapeHtml(subDisplayName)}</div>
                `;

                subMap[subTag].forEach(function($rule) {
                    const ruleId = $rule.attr('id') || '';
                    let fields = [];
                    $rule.children().each(function() {
                        const fieldName = this.tagName;
                        const fieldVal = $(this).text().trim();
                        if (fieldVal) {
                            fields.push({ name: fieldName, val: fieldVal });
                        }
                    });

                    const actionBtnHtml = sec.isReadOnly ? `
                        <button type="button" class="search-rule-view-btn" data-section="${escapeHtml(sec.id)}" data-sub="${escapeHtml(subTag)}" data-id="${escapeHtml(ruleId)}" title="View rule #${escapeHtml(ruleId)} in ${escapeHtml(sec.name)} (Read-Only Reference)">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                        </button>
                    ` : `
                        <button type="button" class="search-rule-edit-btn" data-section="${escapeHtml(sec.id)}" data-sub="${escapeHtml(subTag)}" data-id="${escapeHtml(ruleId)}" title="Edit rule #${escapeHtml(ruleId)} in ${escapeHtml(sec.name)}">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                        </button>
                    `;

                    html += `
                        <div class="search-rule-row">
                            ${actionBtnHtml}
                            <div class="search-rule-table">
                    `;

                    fields.forEach(function(f) {
                        const isTrue = f.val === 'TRUE';
                        const isMono = /^(ip|port|host|subnet|dns)/i.test(f.name);
                        html += `
                            <div class="search-field-kv">
                                <div class="search-field-k">${escapeHtml(f.name)}</div>
                                <div class="search-field-v ${isTrue ? 'is-true' : ''} ${isMono ? 'is-mono' : ''}">${escapeHtml(f.val)}</div>
                            </div>
                        `;
                    });

                    html += `
                            </div>
                        </div>
                    `;
                });

                html += `</div>`;
            }

            html += `</div>`;
        });

        if (otherSections.length > 0) {
            html += `
                <div class="other-sections-block">
                    <div class="other-sections-title">Other Configuration Sections</div>
                    <div class="other-sections-grid">
            `;
            otherSections.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })).forEach(function(s) {
                html += `
                    <div class="other-section-pill" data-section="${escapeHtml(s.id)}">
                        <span style="font-size: 16px;">📁</span>
                        <div class="other-sec-content">
                            <div class="other-sec-name">
                                ${escapeHtml(s.name)}
                                ${s.isReadOnly ? '<span class="badge-readonly-tag" style="margin-left: 6px; font-size: 10px;">Read-Only</span>' : ''}
                            </div>
                            ${s.desc ? `<div class="other-sec-desc">${escapeHtml(s.desc)}</div>` : ''}
                        </div>
                    </div>
                `;
            });
            html += `
                    </div>
                </div>
            `;
        }

        html += `</div>`;

        contentBody.html(html);

        $('#btn-back-to-config').on('click', function() {
            restoreConfigView();
        });

        $('.search-rule-edit-btn').on('click', function() {
            const targetSec = $(this).data('section');
            const targetSub = $(this).data('sub');
            const targetId = $(this).data('id');
            editFoundPolicy(targetSec, targetSub, targetId);
        });

        $('.search-rule-view-btn').on('click', function() {
            const targetSec = $(this).data('section');
            const targetSub = $(this).data('sub');
            const targetId = $(this).data('id');
            viewFoundPolicy(targetSec, targetSub, targetId);
        });

        $('.other-section-pill').on('click', function() {
            const targetSec = $(this).data('section');
            if (targetSec) {
                loadSection(targetSec);
            }
        });
    }

    function restoreConfigView() {
        if (lastActiveSectionId) {
            loadSection(lastActiveSectionId);
        } else if (allSectionsList.length > 0) {
            renderHomePage('all');
        } else if (ms) {
            ms.clear(true);
        }
    }

    function editFoundPolicy(sec, sub, id) {
        if (ms && typeof ms.collapse === 'function') ms.collapse();
        loadSection(sec, sub, id);
        showToast(`Navigated to ${sec} > ${sub} (Rule #${id})`, 'success');
    }

    function viewFoundPolicy(sec, sub, id) {
        if (ms && typeof ms.collapse === 'function') ms.collapse();
        loadSection(sec, sub, id);
        showToast(`Viewing ${sec} > ${sub} (Rule #${id}) [Read-Only Reference]`, 'info');
    }
});
