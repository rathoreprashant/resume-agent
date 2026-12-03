(() => {
  const state = {
    token: localStorage.getItem('ra_token') || '',
    user: null,
    profile: null,
    templates: [],
    templateFilter: 'All',
    resumes: [],
    activeResume: null,
    authMode: 'login',
    jdMode: 'text',
    selectedTemplate: 'modern',
    wsTab: 'preview',
    pendingOptimization: null,
    chatHistory: [],
    chatUndoStack: [],
    cvBlobUrl: null,
    cvPreviewMode: 'pdf',
    cvTextCache: '',
  };

  const $ = (id) => document.getElementById(id);

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg) {
    const el = $('globalToast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 3400);
  }

  async function api(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (state.token) headers['Authorization'] = `Bearer ${state.token}`;
    if (opts.body && !(opts.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(path, { ...opts, headers });
    if (res.status === 401 && state.token) {
      logout();
      throw new Error('Session expired. Please sign in again.');
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
      return data;
    }
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return res;
  }

  function hasPerm(perm) {
    return Boolean(state.user?.permissions?.includes(perm));
  }

  function setSidebarOpen(open) {
    $('sidebar').classList.toggle('open', open);
    $('sidebarBackdrop').classList.toggle('hidden', !open);
  }

  function logout() {
    state.token = '';
    state.user = null;
    localStorage.removeItem('ra_token');
    setSidebarOpen(false);
    $('appView').classList.add('hidden');
    $('authView').classList.remove('hidden');
  }

  function switchPage(page) {
    document.querySelectorAll('.page').forEach((p) => p.classList.add('hidden'));
    document.querySelectorAll('.nav-item').forEach((n) => n.classList.remove('active'));
    $(`page-${page}`)?.classList.remove('hidden');
    document.querySelector(`.nav-item[data-page="${page}"]`)?.classList.add('active');
    setSidebarOpen(false);

    if (page === 'dashboard') loadResumes();
    if (page === 'profile') loadProfile();
    if (page === 'templates') renderTemplateGallery();
    if (page === 'admin') loadAdminData();
  }

  /* ── Auth ─────────────────────────────────────────────────────────────── */
  $('authTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-auth-mode]');
    if (!btn) return;
    state.authMode = btn.dataset.authMode;
    document.querySelectorAll('[data-auth-mode]').forEach((b) => b.classList.toggle('active', b === btn));
    $('registerNameWrap').classList.toggle('hidden', state.authMode !== 'register');
    $('authSubmitBtn').textContent = state.authMode === 'register' ? 'Create Account' : 'Sign In';
    $('authError').classList.add('hidden');
  });

  $('authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('authError').classList.add('hidden');
    const email = $('authEmail').value.trim();
    const password = $('authPassword').value;
    const name = $('authName').value.trim();
    try {
      const endpoint = state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const data = await api(endpoint, {
        method: 'POST',
        body: JSON.stringify(state.authMode === 'register' ? { email, password, name } : { email, password }),
      });
      state.token = data.token;
      state.user = data.user;
      localStorage.setItem('ra_token', data.token);
      await enterApp();
    } catch (err) {
      $('authError').textContent = err.message;
      $('authError').classList.remove('hidden');
    }
  });

  $('logoutBtn').addEventListener('click', logout);
  $('mobileMenuBtn').addEventListener('click', () => {
    const isOpen = $('sidebar').classList.contains('open');
    setSidebarOpen(!isOpen);
  });
  $('sidebarBackdrop').addEventListener('click', () => setSidebarOpen(false));

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchPage(btn.dataset.page));
  });

  async function enterApp() {
    $('authView').classList.add('hidden');
    $('appView').classList.remove('hidden');
    $('userNameLabel').textContent = state.user.name;
    $('userRoleBadge').textContent = state.user.role;
    $('navAdmin').classList.toggle('hidden', !hasPerm('admin:users'));
    $('navBuilder').classList.toggle('hidden', !hasPerm('resume:write'));
    $('dashNewBtn').classList.toggle('hidden', !hasPerm('resume:write'));
    $('chooseCvBtn').classList.toggle('hidden', !hasPerm('cv:upload'));
    $('saveProfileBtn').classList.toggle('hidden', !hasPerm('profile:write'));
    $('openCustomTemplateBtn').classList.toggle('hidden', !hasPerm('resume:write'));

    await loadTemplates();
    await loadProfile();
    await loadResumes();
    switchPage('dashboard');
  }

  /* ── Templates & Custom Template Builder ─────────────────────────────── */
  async function loadTemplates() {
    const data = await api('/api/resumes/templates/gallery');
    state.templates = data.templates || [];
    renderBuilderTemplatePicker();
  }

  function renderBuilderTemplatePicker() {
    const container = $('builderTemplatePicker');
    container.innerHTML = state.templates
      .map(
        (t) => `
      <div class="template-mini-card ${state.selectedTemplate === t.id ? 'selected' : ''}" data-tpl="${esc(t.id)}">
        <div class="tpl-swatch" style="background:${esc(t.accentColor || '#2563eb')};"></div>
        <div class="row-between">
          <strong style="font-size:13px;">${esc(t.name)}</strong>
          <span class="badge ${t.isCustom ? 'badge-primary' : 'badge-neutral'}">${esc(t.isCustom ? 'Custom' : t.atsScore)}</span>
        </div>
        <div class="muted-note" style="margin-top:4px;">${esc(t.bestFor)}</div>
      </div>`
      )
      .join('');

    container.querySelectorAll('[data-tpl]').forEach((el) => {
      el.addEventListener('click', () => {
        state.selectedTemplate = el.dataset.tpl;
        renderBuilderTemplatePicker();
      });
    });
  }

  function renderTemplateGallery() {
    const categories = ['All', ...Array.from(new Set(state.templates.map((t) => t.category || 'Modern')))];
    $('templateCategoryFilters').innerHTML = categories
      .map(
        (cat) =>
          `<button type="button" class="pill-btn ${state.templateFilter === cat ? 'active' : ''}" data-tpl-cat="${esc(cat)}">${esc(cat)}</button>`
      )
      .join('');

    $('templateCategoryFilters').querySelectorAll('[data-tpl-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.templateFilter = btn.dataset.tplCat;
        renderTemplateGallery();
      });
    });

    const sampleContent = state.profile?.full_name
      ? state.profile
      : {
          full_name: 'Alex Morgan',
          headline: 'Senior Software & AI Engineer',
          email: 'alex@example.com',
          phone: '+1 (555) 234-5678',
          location: 'San Francisco, CA',
          summary: 'Experienced engineer delivering scalable cloud architectures and AI automation systems.',
          skills: [{ category: 'Engineering', items: ['TypeScript', 'Python', 'Cloudflare Workers', 'React', 'PostgreSQL'] }],
          experience: [
            {
              role: 'Senior Software Engineer',
              company: 'Acme Cloud',
              location: 'Remote',
              start_date: '2022',
              end_date: 'Present',
              highlights: ['Architected serverless APIs serving 10M+ monthly requests with 99.98% uptime.'],
            },
          ],
          education: [{ degree: 'B.S. Computer Science', institution: 'State University', location: '', start_date: '2016', end_date: '2020' }],
          certifications: [],
          projects: [],
          achievements: [],
        };

    const filtered = state.templateFilter === 'All'
      ? state.templates
      : state.templates.filter((t) => (t.category || 'Modern') === state.templateFilter);

    $('templateGalleryGrid').innerHTML = filtered
      .map(
        (t) => `
      <div class="card stack-sm">
        <div class="tpl-swatch" style="background:${esc(t.accentColor || '#2563eb')};"></div>
        <div class="row-between">
          <strong>${esc(t.name)}</strong>
          <span class="badge ${t.isCustom ? 'badge-success' : 'badge-primary'}">${t.isCustom ? 'Custom' : `ATS ${esc(t.atsScore)}`}</span>
        </div>
        <div class="muted-note">${esc(t.category)} • ${esc(t.bestFor)}</div>
        <p style="margin:4px 0; font-size:13px; color:#334155;">${esc(t.description)}</p>
        <div class="btn-row" style="margin-top:auto; padding-top:8px;">
          <button class="btn btn-secondary btn-sm" data-preview-tpl="${esc(t.id)}">Preview</button>
          <button class="btn btn-primary btn-sm" data-use-tpl="${esc(t.id)}">Use in Builder</button>
          ${t.isCustom && hasPerm('resume:write') ? `<button class="btn btn-danger btn-sm" data-del-tpl="${esc(t.id)}">Delete</button>` : ''}
        </div>
      </div>`
      )
      .join('');

    $('templateGalleryGrid').querySelectorAll('[data-preview-tpl]').forEach((btn) => {
      btn.addEventListener('click', () => openTemplatePreviewModal(btn.dataset.previewTpl, sampleContent));
    });
    $('templateGalleryGrid').querySelectorAll('[data-use-tpl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedTemplate = btn.dataset.useTpl;
        renderBuilderTemplatePicker();
        switchPage('builder');
      });
    });
    $('templateGalleryGrid').querySelectorAll('[data-del-tpl]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this custom template?')) return;
        const data = await api(`/api/resumes/templates/custom/${btn.dataset.delTpl}`, { method: 'DELETE' });
        state.templates = data.templates || [];
        if (state.selectedTemplate === btn.dataset.delTpl) state.selectedTemplate = 'modern';
        renderBuilderTemplatePicker();
        renderTemplateGallery();
        showToast('Custom template deleted');
      });
    });
  }

  function openTemplatePreviewModal(templateId, content) {
    const tpl = state.templates.find((t) => t.id === templateId);
    $('modalTemplateTitle').textContent = `${tpl?.name || templateId} — Preview`;
    const c = content || {};
    const accent = tpl?.accentColor || '#2563eb';
    const isBanner = tpl?.layout === 'banner';
    const isCentered = tpl?.layout === 'centered';
    const headerCss = isBanner
      ? `background:${accent}14; border-left:4px solid ${accent}; padding:14px; border-radius:6px;`
      : isCentered
        ? `border-bottom:2px solid ${accent}; padding-bottom:10px; text-align:center;`
        : `border-top:4px solid ${accent}; padding-top:12px;`;

    $('modalTemplateBody').innerHTML = `
      <div style="font-family:${esc(tpl?.fontFamily || 'Inter, sans-serif')};">
        <div style="${headerCss}">
          <h2 style="margin:0; color:${esc(accent)};">${esc(c.full_name || 'Your Name')}</h2>
          <div style="color:#475569; margin-bottom:6px;">${esc(c.headline || 'Professional Headline')}</div>
          <div style="font-size:12px; color:#64748b;">${[c.email, c.phone, c.location].filter(Boolean).map(esc).join(' • ')}</div>
        </div>
        <h4 style="text-transform:uppercase; font-size:12px; color:${esc(accent)}; border-bottom:1px solid #e2e8f0; padding-bottom:3px; margin-top:14px;">Summary</h4>
        <p style="font-size:13px;">${esc(c.summary || '')}</p>
        <h4 style="text-transform:uppercase; font-size:12px; color:${esc(accent)}; border-bottom:1px solid #e2e8f0; padding-bottom:3px;">Experience</h4>
        ${(c.experience || [])
          .map(
            (e) => `<div style="margin-bottom:8px;"><strong>${esc(e.role)}</strong> — ${esc(e.company)} (${esc(e.start_date)} – ${esc(e.end_date)})<ul>${(e.highlights || []).map((h) => `<li>${esc(h)}</li>`).join('')}</ul></div>`
          )
          .join('')}
      </div>`;
    $('templateModal').classList.remove('hidden');
  }

  $('closeTemplateModalBtn').addEventListener('click', () => $('templateModal').classList.add('hidden'));
  $('closeTemplateModalBg').addEventListener('click', () => $('templateModal').classList.add('hidden'));

  $('openCustomTemplateBtn').addEventListener('click', () => $('customTemplateModal').classList.remove('hidden'));
  $('closeCustomTplBtn').addEventListener('click', () => $('customTemplateModal').classList.add('hidden'));
  $('closeCustomTplBg').addEventListener('click', () => $('customTemplateModal').classList.add('hidden'));
  $('cancelCustomTplBtn').addEventListener('click', () => $('customTemplateModal').classList.add('hidden'));

  $('customTemplateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const payload = {
        name: $('ctName').value.trim(),
        bestFor: $('ctBestFor').value.trim(),
        layout: $('ctLayout').value,
        density: $('ctDensity').value,
        accentColor: $('ctAccent').value,
        fontFamily: $('ctFont').value,
        description: $('ctDesc').value.trim(),
      };
      const data = await api('/api/resumes/templates/custom', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.templates = data.templates || [];
      state.templateFilter = 'All';
      $('customTemplateModal').classList.add('hidden');
      $('customTemplateForm').reset();
      renderBuilderTemplatePicker();
      renderTemplateGallery();
      if (state.activeResume) renderWorkspace();
      showToast('Custom template created!');
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  });

  /* ── Shared Card-Based Section Editor (Profile & Tailored Resume) ────── */
  const SECTION_DEFS = {
    experience: {
      key: 'experience',
      defaultTitle: 'Professional Experience',
      addLabel: '+ Add experience',
      fields: [
        { name: 'role', label: 'Job Title / Role', type: 'text', required: true },
        { name: 'company', label: 'Company Name', type: 'text', required: true },
        { name: 'location', label: 'Location', type: 'text' },
        { name: 'start_date', label: 'Start Date', type: 'text', placeholder: 'e.g. Jun 2024' },
        { name: 'end_date', label: 'End Date', type: 'text', placeholder: 'e.g. Current' },
        { name: 'highlights', label: 'Key Responsibilities & Impact (one bullet per line)', type: 'lines' },
      ],
    },
    projects: {
      key: 'projects',
      defaultTitle: 'Key Projects',
      addLabel: '+ Add project',
      fields: [
        { name: 'title', label: 'Project Title', type: 'text', required: true },
        { name: 'tags', label: 'Tech / Tags (comma-separated)', type: 'csv' },
        { name: 'date_or_tag', label: 'Date or Category Tag', type: 'text', placeholder: 'e.g. 2025 or Open Source' },
        { name: 'url', label: 'Project URL (Optional)', type: 'url' },
        { name: 'points', label: 'Project Highlights (one bullet per line)', type: 'lines' },
      ],
    },
    skills: {
      key: 'skills',
      defaultTitle: 'Core Skills',
      addLabel: '+ Add skill category',
      fields: [
        { name: 'category', label: 'Category Name', type: 'text', required: true, placeholder: 'e.g. AI & Automation' },
        { name: 'items', label: 'Skills (comma-separated)', type: 'csv', required: true, placeholder: 'n8n, Python, REST APIs, LLM APIs' },
      ],
    },
    education: {
      key: 'education',
      defaultTitle: 'Education',
      addLabel: '+ Add education',
      fields: [
        { name: 'degree', label: 'Degree / Program', type: 'text', required: true },
        { name: 'institution', label: 'Institution / University', type: 'text', required: true },
        { name: 'location', label: 'Location', type: 'text' },
        { name: 'start_date', label: 'Start Year / Date', type: 'text' },
        { name: 'end_date', label: 'End Year / Date', type: 'text' },
        { name: 'details', label: 'Coursework / GPA / Honors (Optional)', type: 'text' },
      ],
    },
    certifications: {
      key: 'certifications',
      defaultTitle: 'Certifications',
      addLabel: '+ Add certification',
      fields: [
        { name: 'name', label: 'Certification Name', type: 'text', required: true },
        { name: 'issuer', label: 'Issuing Organization', type: 'text' },
        { name: 'date', label: 'Date / Year', type: 'text' },
        { name: 'credential_id', label: 'Credential ID (Optional)', type: 'text' },
      ],
    },
    achievements: {
      key: 'achievements',
      defaultTitle: 'Achievements',
      addLabel: '+ Add achievement',
      isPrimitiveString: true,
      fields: [
        { name: 'text', label: 'Achievement Statement', type: 'textarea', required: true },
      ],
    },
    languages: {
      key: 'languages',
      defaultTitle: 'Languages',
      addLabel: '+ Add language',
      fields: [
        { name: 'language', label: 'Language', type: 'text', required: true, placeholder: 'e.g. English' },
        { name: 'proficiency', label: 'Proficiency', type: 'text', placeholder: 'e.g. Native / Fluent (C2)' },
      ],
    },
    volunteer: {
      key: 'volunteer',
      defaultTitle: 'Volunteer & Leadership',
      addLabel: '+ Add volunteer role',
      fields: [
        { name: 'role', label: 'Role', type: 'text', required: true },
        { name: 'organization', label: 'Organization', type: 'text', required: true },
        { name: 'start_date', label: 'Start Date', type: 'text' },
        { name: 'end_date', label: 'End Date', type: 'text' },
        { name: 'highlights', label: 'Highlights (one per line)', type: 'lines' },
      ],
    },
    publications: {
      key: 'publications',
      defaultTitle: 'Publications & Patents',
      addLabel: '+ Add publication',
      fields: [
        { name: 'title', label: 'Title', type: 'text', required: true },
        { name: 'venue', label: 'Journal / Conference / Platform', type: 'text' },
        { name: 'date', label: 'Date', type: 'text' },
        { name: 'url', label: 'URL (Optional)', type: 'url' },
      ],
    },
    awards: {
      key: 'awards',
      defaultTitle: 'Honors & Awards',
      addLabel: '+ Add award',
      fields: [
        { name: 'title', label: 'Award Title', type: 'text', required: true },
        { name: 'issuer', label: 'Issued By', type: 'text' },
        { name: 'date', label: 'Date', type: 'text' },
        { name: 'description', label: 'Description (Optional)', type: 'text' },
      ],
    },
  };

  function renderCardBodyHtml(secKey, item) {
    if (secKey === 'experience' || secKey === 'volunteer') {
      const org = secKey === 'experience' ? item.company : item.organization;
      return `
        <div class="entry-card-left">
          <div class="entry-card-heading">${esc(item.role || 'Role')},<br/>${esc(org || 'Organization')}</div>
          ${item.location ? `<div class="entry-card-sub">${esc(item.location)}</div>` : ''}
          <div class="entry-card-date">${esc(item.start_date || '')}${item.start_date || item.end_date ? ' – ' : ''}${esc(item.end_date || '')}</div>
        </div>
        <div class="entry-card-right">
          ${(item.highlights || []).length
            ? `<ul>${item.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>`
            : '<span class="muted-note">No bullet points added yet.</span>'}
        </div>`;
    }
    if (secKey === 'projects') {
      return `
        <div class="entry-card-left">
          <div class="entry-card-heading">${esc(item.title || 'Project')}</div>
          ${item.date_or_tag ? `<div class="entry-card-date">${esc(item.date_or_tag)}</div>` : ''}
          ${(item.tags || []).length ? `<div class="skill-chip-list">${item.tags.map((t) => `<span class="skill-tag">${esc(t)}</span>`).join('')}</div>` : ''}
        </div>
        <div class="entry-card-right">
          ${(item.points || []).length
            ? `<ul>${item.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`
            : '<span class="muted-note">No highlights added yet.</span>'}
        </div>`;
    }
    if (secKey === 'skills') {
      return `
        <div class="entry-card-left">
          <div class="entry-card-heading">${esc(item.category || 'Category')}</div>
          <div class="entry-card-date">${(item.items || []).length} skill(s)</div>
        </div>
        <div class="entry-card-right">
          <div class="skill-chip-list">
            ${(item.items || []).map((sk) => `<span class="skill-tag">${esc(sk)}</span>`).join('') || '<span class="muted-note">No skills added</span>'}
          </div>
        </div>`;
    }
    if (secKey === 'education') {
      return `
        <div class="entry-card-left">
          <div class="entry-card-heading">${esc(item.degree || 'Degree')}</div>
          <div class="entry-card-sub">${esc(item.institution || '')}${item.location ? `, ${esc(item.location)}` : ''}</div>
          <div class="entry-card-date">${esc(item.start_date || '')}${item.start_date || item.end_date ? ' – ' : ''}${esc(item.end_date || '')}</div>
        </div>
        <div class="entry-card-right">
          ${item.details ? `<p style="margin:0;">${esc(item.details)}</p>` : '<span class="muted-note">Verified education entry</span>'}
        </div>`;
    }
    if (secKey === 'certifications') {
      return `
        <div class="entry-card-left">
          <div class="entry-card-heading">${esc(item.name || 'Certification')}</div>
          ${item.date ? `<div class="entry-card-date">${esc(item.date)}</div>` : ''}
        </div>
        <div class="entry-card-right">
          <div><strong>Issuer:</strong> ${esc(item.issuer || '-')}</div>
          ${item.credential_id ? `<div class="muted-note">Credential ID: ${esc(item.credential_id)}</div>` : ''}
        </div>`;
    }
    if (secKey === 'languages') {
      return `
        <div class="entry-card-left">
          <div class="entry-card-heading">${esc(item.language || 'Language')}</div>
        </div>
        <div class="entry-card-right">${esc(item.proficiency || 'Proficient')}</div>`;
    }
    if (secKey === 'publications') {
      return `
        <div class="entry-card-left">
          <div class="entry-card-heading">${esc(item.title || 'Publication')}</div>
          ${item.date ? `<div class="entry-card-date">${esc(item.date)}</div>` : ''}
        </div>
        <div class="entry-card-right">${esc(item.venue || '')}</div>`;
    }
    if (secKey === 'awards') {
      return `
        <div class="entry-card-left">
          <div class="entry-card-heading">${esc(item.title || 'Award')}</div>
          ${item.date ? `<div class="entry-card-date">${esc(item.date)}</div>` : ''}
        </div>
        <div class="entry-card-right"><strong>${esc(item.issuer || '')}</strong>${item.description ? `<p style="margin:4px 0 0;">${esc(item.description)}</p>` : ''}</div>`;
    }
    return `
      <div class="entry-card-left"><div class="entry-card-heading">Achievement</div></div>
      <div class="entry-card-right">${esc(item)}</div>`;
  }

  function renderInteractiveSections(mountEl, config) {
    const { sections, getItems, setItems, getTitle, setTitle, allowEdit, onChanged } = config;
    mountEl.innerHTML = sections
      .map((secKey) => {
        const def = SECTION_DEFS[secKey];
        const items = getItems(secKey) || [];
        const title = getTitle ? getTitle(secKey, def.defaultTitle) : def.defaultTitle;

        return `
        <div class="card-section-shell" data-sec-shell="${secKey}">
          <div class="section-card-head">
            <div class="section-title-group">
              <span class="section-card-title">${esc(title)}</span>
              ${allowEdit && setTitle ? `<button type="button" class="link-action-btn" data-rename-sec="${secKey}">Rename</button>` : ''}
            </div>
            ${allowEdit ? `<button type="button" class="btn btn-amber btn-sm" data-add-sec="${secKey}">${esc(def.addLabel)}</button>` : ''}
          </div>
          ${
            items.length === 0
              ? `<div class="entry-card" style="padding:16px; text-align:center;"><span class="muted-note">No entries yet. Click "${esc(def.addLabel)}" to add one.</span></div>`
              : items
                  .map(
                    (item, idx) => `
                  <div class="entry-card">
                    <div class="entry-card-body">
                      ${renderCardBodyHtml(secKey, item)}
                    </div>
                    ${
                      allowEdit
                        ? `<div class="entry-card-footer">
                            <button type="button" class="link-action-btn" data-edit-item="${secKey}:${idx}">✎ Edit</button>
                            <button type="button" class="link-action-btn danger" data-del-item="${secKey}:${idx}">🗑 Delete</button>
                            <button type="button" class="link-action-btn" data-move-up="${secKey}:${idx}" ${idx === 0 ? 'disabled style="opacity:0.4;cursor:default;"' : ''}>↑ Move Up</button>
                            <button type="button" class="link-action-btn" data-move-down="${secKey}:${idx}" ${idx === items.length - 1 ? 'disabled style="opacity:0.4;cursor:default;"' : ''}>↓ Move Down</button>
                          </div>`
                        : ''
                    }
                  </div>`
                  )
                  .join('')
          }
        </div>`;
      })
      .join('');

    if (!allowEdit) return;

    mountEl.querySelectorAll('[data-rename-sec]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const secKey = btn.dataset.renameSec;
        const def = SECTION_DEFS[secKey];
        const current = getTitle ? getTitle(secKey, def.defaultTitle) : def.defaultTitle;
        const next = prompt(`Rename section "${current}" to:`, current);
        if (next && next.trim()) {
          setTitle(secKey, next.trim());
          renderInteractiveSections(mountEl, config);
          await onChanged();
        }
      });
    });

    mountEl.querySelectorAll('[data-add-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const secKey = btn.dataset.addSec;
        openItemEditorModal(secKey, null, null, async (newItem) => {
          const next = [...(getItems(secKey) || []), newItem];
          setItems(secKey, next);
          renderInteractiveSections(mountEl, config);
          await onChanged();
        });
      });
    });

    mountEl.querySelectorAll('[data-edit-item]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [secKey, idxStr] = btn.dataset.editItem.split(':');
        const idx = Number(idxStr);
        const list = [...(getItems(secKey) || [])];
        openItemEditorModal(secKey, list[idx], idx, async (updatedItem) => {
          list[idx] = updatedItem;
          setItems(secKey, list);
          renderInteractiveSections(mountEl, config);
          await onChanged();
        });
      });
    });

    mountEl.querySelectorAll('[data-del-item]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const [secKey, idxStr] = btn.dataset.delItem.split(':');
        const idx = Number(idxStr);
        if (!confirm('Remove this card entry?')) return;
        const list = [...(getItems(secKey) || [])];
        list.splice(idx, 1);
        setItems(secKey, list);
        renderInteractiveSections(mountEl, config);
        await onChanged();
      });
    });

    const moveItem = async (secKey, idx, delta) => {
      const list = [...(getItems(secKey) || [])];
      const target = idx + delta;
      if (target < 0 || target >= list.length) return;
      [list[idx], list[target]] = [list[target], list[idx]];
      setItems(secKey, list);
      renderInteractiveSections(mountEl, config);
      await onChanged();
    };

    mountEl.querySelectorAll('[data-move-up]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [secKey, idxStr] = btn.dataset.moveUp.split(':');
        moveItem(secKey, Number(idxStr), -1);
      });
    });
    mountEl.querySelectorAll('[data-move-down]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [secKey, idxStr] = btn.dataset.moveDown.split(':');
        moveItem(secKey, Number(idxStr), 1);
      });
    });
  }

  let activeItemSaveHandler = null;
  function openItemEditorModal(secKey, existingItem, idx, onSave) {
    const def = SECTION_DEFS[secKey];
    $('itemEditorTitle').textContent = `${idx === null ? 'Add' : 'Edit'} ${def.defaultTitle}`;
    const form = $('itemEditorForm');
    activeItemSaveHandler = onSave;

    form.innerHTML =
      def.fields
        .map((f) => {
          let val = '';
          if (existingItem !== null && existingItem !== undefined) {
            if (def.isPrimitiveString) {
              val = String(existingItem);
            } else if (f.type === 'lines') {
              val = (existingItem[f.name] || []).join('\n');
            } else if (f.type === 'csv') {
              val = (existingItem[f.name] || []).join(', ');
            } else {
              val = existingItem[f.name] || '';
            }
          }

          if (f.type === 'lines' || f.type === 'textarea') {
            return `<div class="field">
              <label>${esc(f.label)}</label>
              <textarea name="${esc(f.name)}" rows="${f.type === 'lines' ? 5 : 3}" ${f.required ? 'required' : ''} placeholder="${esc(f.placeholder || '')}">${esc(val)}</textarea>
            </div>`;
          }
          return `<div class="field">
            <label>${esc(f.label)}</label>
            <input name="${esc(f.name)}" type="${f.type === 'url' ? 'url' : 'text'}" value="${esc(val)}" ${f.required ? 'required' : ''} placeholder="${esc(f.placeholder || '')}" />
          </div>`;
        })
        .join('') +
      `<div class="row-end" style="margin-top:8px;">
        <button type="button" class="btn btn-secondary" id="itemEditorCancelBtn">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Card</button>
      </div>`;

    form.dataset.secKey = secKey;
    $('itemEditorCancelBtn').addEventListener('click', () => $('itemEditorModal').classList.add('hidden'));
    $('itemEditorModal').classList.remove('hidden');
  }

  $('itemEditorForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const secKey = e.target.dataset.secKey;
    const def = SECTION_DEFS[secKey];
    const fd = new FormData(e.target);

    let result;
    if (def.isPrimitiveString) {
      result = String(fd.get('text') || '').trim();
    } else {
      result = {};
      for (const f of def.fields) {
        const raw = String(fd.get(f.name) || '');
        if (f.type === 'lines') {
          result[f.name] = raw.split('\n').map((s) => s.trim()).filter(Boolean);
        } else if (f.type === 'csv') {
          result[f.name] = raw.split(',').map((s) => s.trim()).filter(Boolean);
        } else {
          result[f.name] = raw.trim();
        }
      }
    }

    $('itemEditorModal').classList.add('hidden');
    if (activeItemSaveHandler) {
      await activeItemSaveHandler(result);
    }
  });

  $('closeItemEditorBtn').addEventListener('click', () => $('itemEditorModal').classList.add('hidden'));
  $('closeItemEditorBg').addEventListener('click', () => $('itemEditorModal').classList.add('hidden'));

  /* ── Master Profile, Extended Fields & Original CV Preview ────────────── */
  async function loadProfile() {
    const data = await api('/api/profile');
    state.profile = data.profile;
    populateProfileForm(data.profile);
  }

  function populateProfileForm(p) {
    if (!p) return;
    $('pfName').value = p.full_name || '';
    $('pfEmail').value = p.email || '';
    $('pfPhone').value = p.phone || '';
    $('pfLocation').value = p.location || '';
    $('pfDomain').value = p.domain || '';
    $('pfExpLevel').value = p.experience_level || 'mid';
    $('pfHeadline').value = p.headline || '';
    $('pfLinkedin').value = p.linkedin_url || '';
    $('pfGithub').value = p.github_url || '';
    $('pfPortfolio').value = p.portfolio_url || '';
    $('pfTargetRoles').value = (p.career_preferences?.target_roles || []).join(', ');
    $('pfWorkMode').value = p.career_preferences?.work_mode || 'any';
    $('pfPreferredLocations').value = (p.career_preferences?.preferred_locations || []).join(', ');
    $('pfYearsExp').value = p.career_preferences?.years_of_experience || '';
    $('pfWorkAuth').value = p.career_preferences?.work_authorization || '';
    $('pfNoticePeriod').value = p.career_preferences?.notice_period || '';
    $('pfSalaryExp').value = p.career_preferences?.salary_expectation || '';
    $('pfSummary').value = p.summary || '';

    if (p.source_cv_filename) {
      $('currentCvInfo').textContent = `Uploaded CV: ${p.source_cv_filename}`;
      $('downloadSourceCvBtn').classList.remove('hidden');
      $('previewSourceCvBtn').classList.remove('hidden');
    } else {
      $('currentCvInfo').textContent = 'No CV uploaded yet.';
      $('downloadSourceCvBtn').classList.add('hidden');
      $('previewSourceCvBtn').classList.add('hidden');
    }

    renderProfileCards();
  }

  function renderProfileCards() {
    const p = state.profile;
    if (!p) return;
    if (!p.extra_sections) {
      p.extra_sections = { languages: [], volunteer: [], publications: [], awards: [], interests: [], section_titles: {} };
    }

    const mount = $('profileCardsMount');
    const canEdit = hasPerm('profile:write');
    renderInteractiveSections(mount, {
      sections: ['experience', 'skills', 'projects', 'education', 'certifications', 'achievements', 'languages', 'publications', 'volunteer', 'awards'],
      allowEdit: canEdit,
      getTitle: (k, fb) => p.extra_sections?.section_titles?.[k] || fb,
      setTitle: (k, val) => {
        p.extra_sections.section_titles = { ...(p.extra_sections.section_titles || {}), [k]: val };
      },
      getItems: (k) => (['languages', 'volunteer', 'publications', 'awards'].includes(k) ? p.extra_sections[k] || [] : p[k] || []),
      setItems: (k, val) => {
        if (['languages', 'volunteer', 'publications', 'awards'].includes(k)) p.extra_sections[k] = val;
        else p[k] = val;
      },
      onChanged: async () => {
        await saveProfileFromState(true);
      },
    });
  }

  function collectIdentityIntoProfile() {
    if (!state.profile) return {};
    return {
      ...state.profile,
      full_name: $('pfName').value.trim(),
      email: $('pfEmail').value.trim(),
      phone: $('pfPhone').value.trim(),
      location: $('pfLocation').value.trim(),
      domain: $('pfDomain').value.trim(),
      experience_level: $('pfExpLevel').value,
      headline: $('pfHeadline').value.trim(),
      linkedin_url: $('pfLinkedin').value.trim(),
      github_url: $('pfGithub').value.trim(),
      portfolio_url: $('pfPortfolio').value.trim(),
      career_preferences: {
        target_roles: $('pfTargetRoles').value.split(',').map((s) => s.trim()).filter(Boolean),
        work_mode: $('pfWorkMode').value,
        preferred_locations: $('pfPreferredLocations').value.split(',').map((s) => s.trim()).filter(Boolean),
        years_of_experience: $('pfYearsExp').value.trim(),
        work_authorization: $('pfWorkAuth').value.trim(),
        notice_period: $('pfNoticePeriod').value.trim(),
        salary_expectation: $('pfSalaryExp').value.trim(),
      },
      summary: $('pfSummary').value.trim(),
    };
  }

  async function saveProfileFromState(silent = false) {
    try {
      const payload = collectIdentityIntoProfile();
      const data = await api('/api/profile', { method: 'PUT', body: JSON.stringify(payload) });
      state.profile = data.profile;
      showToast(silent ? 'Card updated & saved' : 'Master Profile saved');
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  }

  $('saveProfileBtn').addEventListener('click', () => saveProfileFromState(false));

  $('chooseCvBtn').addEventListener('click', () => $('cvFileInput').click());
  $('cvFileInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    $('chooseCvBtn').disabled = true;
    $('chooseCvBtn').textContent = 'Extracting CV with AI...';
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await api('/api/profile/upload-cv', { method: 'POST', body: fd });
      state.profile = data.profile;
      populateProfileForm(data.profile);
      showToast('CV extracted into editable cards!');
    } catch (err) {
      showToast(`Upload failed: ${err.message}`);
    } finally {
      $('chooseCvBtn').disabled = false;
      $('chooseCvBtn').textContent = 'Upload & Extract CV';
      e.target.value = '';
    }
  });

  $('downloadSourceCvBtn').addEventListener('click', async () => {
    try {
      const res = await api('/api/profile/cv');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = state.profile?.source_cv_filename || 'cv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(err.message);
    }
  });

  function renderCvPreviewBody() {
    const showPdf = state.cvPreviewMode === 'pdf' && Boolean(state.cvBlobUrl);
    $('cvPreviewPdfWrap').classList.toggle('hidden', !showPdf);
    $('cvPreviewTextWrap').classList.toggle('hidden', showPdf);
    $('cvPreviewTextWrap').textContent = state.cvTextCache || 'No readable text extracted.';
    $('cvPreviewToggleModeBtn').textContent = showPdf ? 'View Extracted Text' : 'View PDF Document';
  }

  $('previewSourceCvBtn').addEventListener('click', async () => {
    try {
      $('previewSourceCvBtn').disabled = true;
      $('previewSourceCvBtn').textContent = 'Loading Preview...';
      const meta = await api('/api/profile/cv/preview');
      $('cvPreviewTitle').textContent = meta.filename || 'Original Uploaded CV';
      $('cvPreviewSubtitle').textContent = meta.is_pdf
        ? 'PDF Document Preview (switch to Extracted Text anytime)'
        : 'Formatted Extracted Text Preview';
      state.cvTextCache = meta.text_preview || '';

      if (state.cvBlobUrl) {
        URL.revokeObjectURL(state.cvBlobUrl);
        state.cvBlobUrl = null;
      }

      if (meta.is_pdf) {
        const pdfRes = await api('/api/profile/cv?inline=1');
        const blob = await pdfRes.blob();
        state.cvBlobUrl = URL.createObjectURL(blob);
        $('cvPreviewIframe').src = state.cvBlobUrl;
        state.cvPreviewMode = 'pdf';
        $('cvPreviewToggleModeBtn').classList.remove('hidden');
      } else {
        state.cvPreviewMode = 'text';
        $('cvPreviewToggleModeBtn').classList.add('hidden');
      }

      renderCvPreviewBody();
      $('cvPreviewModal').classList.remove('hidden');
    } catch (err) {
      showToast(`Preview failed: ${err.message}`);
    } finally {
      $('previewSourceCvBtn').disabled = false;
      $('previewSourceCvBtn').textContent = 'Preview Original CV';
    }
  });

  $('cvPreviewToggleModeBtn').addEventListener('click', () => {
    state.cvPreviewMode = state.cvPreviewMode === 'pdf' ? 'text' : 'pdf';
    renderCvPreviewBody();
  });

  const closeCvPreviewModal = () => {
    $('cvPreviewModal').classList.add('hidden');
    $('cvPreviewIframe').src = 'about:blank';
  };
  $('closeCvPreviewBtn').addEventListener('click', closeCvPreviewModal);
  $('closeCvPreviewBg').addEventListener('click', closeCvPreviewModal);

  /* ── Dashboard & Resume Management ────────────────────────────────────── */
  $('dashNewBtn').addEventListener('click', () => {
    $('resumeWorkspace').classList.add('hidden');
    switchPage('builder');
  });

  async function loadResumes() {
    const data = await api('/api/resumes');
    state.resumes = data.resumes || [];
    renderDashboard();
  }

  function renderDashboard() {
    const el = $('dashboardList');
    if (!state.resumes.length) {
      el.innerHTML = `
        <div class="card" style="grid-column: 1 / -1; text-align:center; padding:40px;">
          <h3 style="margin:0 0 8px;">No tailored resumes yet</h3>
          <p class="muted-note" style="margin-bottom:16px;">Complete your profile or upload a CV, then generate your first JD-tailored resume.</p>
          ${hasPerm('resume:write') ? '<button class="btn btn-primary" id="emptyCreateBtn">Open AI Resume Builder</button>' : ''}
        </div>`;
      $('emptyCreateBtn')?.addEventListener('click', () => switchPage('builder'));
      return;
    }

    el.innerHTML = state.resumes
      .map(
        (r) => `
      <div class="card resume-card">
        <div>
          <div class="row-between">
            <span class="badge ${(r.analysis?.overall_match_score ?? 0) >= 95 ? 'badge-success' : 'badge-primary'}">${r.analysis?.overall_match_score ?? 0}% Match</span>
            <span class="badge ${r.status === 'final' ? 'badge-success' : 'badge-neutral'}">${esc(r.status)} • v${r.version}</span>
          </div>
          <h3 style="margin-top:10px;">${esc(r.title)}</h3>
          <div class="muted-note">${esc(r.target_role)}${r.target_company ? ` • ${esc(r.target_company)}` : ''}</div>
          <div class="muted-note" style="margin-top:4px;">Template: ${esc(r.template_id)}</div>
        </div>
        <div class="btn-row">
          <button class="btn btn-primary btn-sm" data-open-id="${esc(r.id)}">Open</button>
          <button class="btn btn-secondary btn-sm" data-dl-pdf="${esc(r.id)}">PDF</button>
          <button class="btn btn-secondary btn-sm" data-dl-docx="${esc(r.id)}">DOCX</button>
          ${hasPerm('resume:write') ? `<button class="btn btn-ghost btn-sm" data-dup-id="${esc(r.id)}">Duplicate</button>` : ''}
          ${hasPerm('resume:delete') ? `<button class="btn btn-danger btn-sm" data-del-id="${esc(r.id)}">Delete</button>` : ''}
        </div>
      </div>`
      )
      .join('');

    el.querySelectorAll('[data-open-id]').forEach((b) => b.addEventListener('click', () => openResumeInWorkspace(b.dataset.openId)));
    el.querySelectorAll('[data-dl-pdf]').forEach((b) => b.addEventListener('click', () => downloadExport(b.dataset.dlPdf, 'pdf')));
    el.querySelectorAll('[data-dl-docx]').forEach((b) => b.addEventListener('click', () => downloadExport(b.dataset.dlDocx, 'docx')));
    el.querySelectorAll('[data-dup-id]').forEach((b) => b.addEventListener('click', () => duplicateResume(b.dataset.dupId)));
    el.querySelectorAll('[data-del-id]').forEach((b) => b.addEventListener('click', () => deleteResume(b.dataset.delId)));
  }

  async function openResumeInWorkspace(id) {
    const data = await api(`/api/resumes/${id}`);
    state.activeResume = data.resume;
    state.chatHistory = [];
    state.chatUndoStack = [];
    $('wsChatMessages').innerHTML = `<div class="chat-bubble assistant">Loaded "${esc(data.resume.title)}". Ask me to refine bullets, adjust summary tone, or inspect JD gaps in real time.</div>`;
    $('wsChatUndoBtn').classList.add('hidden');
    switchPage('builder');
    setWorkspaceTab('preview');
    renderWorkspace();
  }

  async function duplicateResume(id) {
    await api(`/api/resumes/${id}/duplicate`, { method: 'POST' });
    showToast('Resume duplicated');
    await loadResumes();
  }

  async function deleteResume(id) {
    if (!confirm('Delete this resume permanently?')) return;
    await api(`/api/resumes/${id}`, { method: 'DELETE' });
    showToast('Resume deleted');
    if (state.activeResume?.id === id) {
      state.activeResume = null;
      $('resumeWorkspace').classList.add('hidden');
    }
    await loadResumes();
  }

  async function downloadExport(id, format) {
    try {
      const res = await api(`/api/resumes/${id}/export?format=${format}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `resume_${id.slice(0, 8)}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(`Export error: ${err.message}`);
    }
  }

  /* ── Builder & Active Workspace ───────────────────────────────────────── */
  document.querySelectorAll('[data-jd-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.jdMode = btn.dataset.jdMode;
      document.querySelectorAll('[data-jd-mode]').forEach((b) => b.classList.toggle('active', b === btn));
      $('jdTextWrap').classList.toggle('hidden', state.jdMode !== 'text');
      $('jdUrlWrap').classList.toggle('hidden', state.jdMode !== 'url');
    });
  });

  $('generateResumeBtn').addEventListener('click', async () => {
    $('builderError').classList.add('hidden');
    const payload = {
      target_role: $('builderTargetRole').value.trim(),
      title: $('builderTitle').value.trim(),
      template_id: state.selectedTemplate,
    };
    if (state.jdMode === 'url') payload.job_url = $('builderJobUrl').value.trim();
    else payload.jd_text = $('builderJdText').value.trim();

    $('generateResumeBtn').disabled = true;
    $('generateResumeBtn').textContent = 'Analyzing JD & Tailoring Resume...';
    try {
      const data = await api('/api/resumes/generate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.activeResume = data.resume;
      state.chatHistory = [];
      state.chatUndoStack = [];
      $('wsChatUndoBtn').classList.add('hidden');
      setWorkspaceTab('preview');
      renderWorkspace();
      showToast('Tailored resume generated!');
    } catch (err) {
      $('builderError').textContent = err.message;
      $('builderError').classList.remove('hidden');
    } finally {
      $('generateResumeBtn').disabled = false;
      $('generateResumeBtn').textContent = 'Generate Tailored Resume';
    }
  });

  function setWorkspaceTab(tab) {
    state.wsTab = tab;
    const isCards = tab === 'cards';
    $('wsViewPreviewTab').classList.toggle('active', !isCards);
    $('wsViewCardsTab').classList.toggle('active', isCards);
    $('wsPreviewContainer').classList.toggle('hidden', isCards);
    $('wsEditorContainer').classList.toggle('hidden', !isCards);
    $('wsSaveCardsBtn').classList.toggle('hidden', !isCards || !hasPerm('resume:write'));
    if (isCards && state.activeResume) {
      renderResumeEditorCards();
    }
  }

  $('wsViewPreviewTab').addEventListener('click', () => setWorkspaceTab('preview'));
  $('wsViewCardsTab').addEventListener('click', () => setWorkspaceTab('cards'));
  $('wsToggleEditBtn').addEventListener('click', () => {
    setWorkspaceTab(state.wsTab === 'cards' ? 'preview' : 'cards');
  });
  $('wsCancelEditBtn').addEventListener('click', () => setWorkspaceTab('preview'));

  function renderResumeEditorCards() {
    const r = state.activeResume;
    if (!r) return;
    $('edTitle').value = r.title || '';
    $('edStatus').value = r.status || 'draft';
    $('edHeadline').value = r.content.headline || '';
    $('edSummary').value = r.content.summary || '';

    renderInteractiveSections($('wsEditableCardsMount'), {
      sections: ['experience', 'skills', 'projects', 'education', 'certifications', 'achievements'],
      allowEdit: hasPerm('resume:write'),
      getTitle: (k, fb) => r.content.section_titles?.[k] || fb,
      setTitle: (k, val) => {
        r.content.section_titles = { ...(r.content.section_titles || {}), [k]: val };
      },
      getItems: (k) => r.content[k] || [],
      setItems: (k, val) => {
        r.content[k] = val;
      },
      onChanged: async () => {
        await persistActiveResumeChanges('Section card updated');
      },
    });
  }

  async function persistActiveResumeChanges(toastMsg = 'Resume updated') {
    const r = state.activeResume;
    if (!r) return;
    try {
      r.content.headline = $('edHeadline').value.trim() || r.content.headline;
      r.content.summary = $('edSummary').value.trim() || r.content.summary;
      const data = await api(`/api/resumes/${r.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: $('edTitle').value.trim() || r.title,
          status: $('edStatus').value || r.status,
          content: r.content,
        }),
      });
      state.activeResume = data.resume;
      renderWorkspace();
      showToast(toastMsg);
    } catch (err) {
      showToast(`Save failed: ${err.message}`);
    }
  }

  $('wsSaveEditBtn').addEventListener('click', async () => {
    await persistActiveResumeChanges('Resume updated');
    setWorkspaceTab('preview');
  });
  $('wsSaveCardsBtn').addEventListener('click', () => persistActiveResumeChanges('Manual edits saved'));

  function renderWorkspace() {
    const r = state.activeResume;
    if (!r) return;
    $('resumeWorkspace').classList.remove('hidden');
    $('wsTitle').textContent = r.title;
    $('wsMeta').textContent = `${r.target_role} • ${r.target_company || 'Target Company'} • Version ${r.version} (${r.status})`;
    $('wsPreviewContainer').innerHTML = r.preview_html || '';
    const tplObj = state.templates.find((t) => t.id === r.template_id);
    $('wsCurrentTemplateLabel').textContent = `Active: ${tplObj?.name || r.template_id}`;

    const canWrite = hasPerm('resume:write');
    $('wsToggleEditBtn').classList.toggle('hidden', !canWrite);
    $('wsRegenerateBtn').classList.toggle('hidden', !canWrite);
    $('wsDuplicateBtn').classList.toggle('hidden', !canWrite);
    $('wsOptimizeBox').classList.toggle('hidden', !canWrite);
    $('wsChatCard').classList.toggle('hidden', !canWrite);

    $('wsTemplateSwitcher').innerHTML = state.templates
      .map(
        (t) => `<button class="pill-btn ${r.template_id === t.id ? 'active' : ''}" data-switch-tpl="${esc(t.id)}" ${!canWrite ? 'disabled' : ''}>${esc(t.name)}</button>`
      )
      .join('');
    $('wsTemplateSwitcher').querySelectorAll('[data-switch-tpl]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const data = await api(`/api/resumes/${r.id}/template`, {
          method: 'PATCH',
          body: JSON.stringify({ template_id: btn.dataset.switchTpl }),
        });
        state.activeResume = data.resume;
        renderWorkspace();
        showToast(`Switched to ${btn.textContent} template`);
      });
    });

    const a = r.analysis || {};
    const overall = a.overall_match_score ?? 0;
    const scoreCircle = $('wsOverallScore');
    scoreCircle.textContent = `${overall}%`;
    scoreCircle.classList.toggle('high', overall >= 95);
    $('wsMatchTierBadge').textContent = overall >= 95 ? '95%+ Top Match' : 'ATS Match';
    $('wsMatchTierBadge').className = `badge ${overall >= 95 ? 'badge-success' : 'badge-primary'}`;

    $('wsSkillsScore').textContent = `${a.skills_match_score ?? 0}%`;
    $('wsSkillsBar').style.width = `${a.skills_match_score ?? 0}%`;
    $('wsExpScore').textContent = `${a.experience_match_score ?? 0}%`;
    $('wsExpBar').style.width = `${a.experience_match_score ?? 0}%`;
    $('wsKwScore').textContent = `${a.keyword_match_score ?? 0}%`;
    $('wsKwBar').style.width = `${a.keyword_match_score ?? 0}%`;

    $('wsRelevanceText').textContent = a.relevance_explanation || '';
    $('wsChangesList').innerHTML = (a.changes_from_original || []).map((c) => `<li>${esc(c)}</li>`).join('');
    $('wsMatchedChips').innerHTML = (a.matched_keywords || []).map((k) => `<span class="chip chip-ok">${esc(k)}</span>`).join('') || '<span class="muted-note">None detected</span>';
    $('wsMissingChips').innerHTML = (a.missing_skills || []).map((k) => `<span class="chip chip-miss">${esc(k)}</span>`).join('') || '<span class="muted-note">No major skill gaps</span>';
    $('wsSuggestionsList').innerHTML = (a.improvement_suggestions || []).map((s) => `<li>${esc(s)}</li>`).join('');

    if (state.wsTab === 'cards') {
      renderResumeEditorCards();
    }
  }

  /* ── 95%+ JD Optimization + Approval Modal ───────────────────────────── */
  $('wsOptimizeBtn').addEventListener('click', async () => {
    const r = state.activeResume;
    if (!r) return;
    $('wsOptimizeBtn').disabled = true;
    $('wsOptimizeBtn').textContent = 'Optimizing from Master Profile...';
    try {
      const data = await api(`/api/resumes/${r.id}/optimize`, {
        method: 'POST',
        body: JSON.stringify({ preview: true }),
      });
      state.pendingOptimization = data;
      $('optBeforeScore').textContent = `${data.current_analysis?.overall_match_score ?? r.analysis?.overall_match_score ?? 0}%`;
      $('optAfterScore').textContent = `${data.optimized_analysis?.overall_match_score ?? 95}%`;
      $('optNotesList').innerHTML = (data.optimization_notes || []).map((n) => `<li>${esc(n)}</li>`).join('');
      $('optPreviewBody').innerHTML = data.preview_html || '';
      $('optimizeApprovalModal').classList.remove('hidden');
    } catch (err) {
      showToast(`Optimization failed: ${err.message}`);
    } finally {
      $('wsOptimizeBtn').disabled = false;
      $('wsOptimizeBtn').textContent = '✨ Optimize CV to 95%+ Match';
    }
  });

  const closeOptModal = () => {
    $('optimizeApprovalModal').classList.add('hidden');
    state.pendingOptimization = null;
  };
  $('closeOptModalBtn').addEventListener('click', closeOptModal);
  $('closeOptModalBg').addEventListener('click', closeOptModal);
  $('rejectOptBtn').addEventListener('click', closeOptModal);

  $('approveOptBtn').addEventListener('click', async () => {
    const r = state.activeResume;
    const opt = state.pendingOptimization;
    if (!r || !opt) return;
    $('approveOptBtn').disabled = true;
    $('approveOptBtn').textContent = 'Applying...';
    try {
      const data = await api(`/api/resumes/${r.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          content: opt.optimized_content,
          analysis: opt.optimized_analysis,
        }),
      });
      state.activeResume = data.resume;
      closeOptModal();
      renderWorkspace();
      showToast('Approved! Optimized CV applied.');
    } catch (err) {
      showToast(`Apply failed: ${err.message}`);
    } finally {
      $('approveOptBtn').disabled = false;
      $('approveOptBtn').textContent = 'Approve & Put in CV';
    }
  });

  /* ── Real-Time AI Resume Copilot Chatbot ─────────────────────────────── */
  function appendChatBubble(role, text) {
    const box = $('wsChatMessages');
    const div = document.createElement('div');
    div.className = `chat-bubble ${role}`;
    div.textContent = text;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  async function sendCopilotMessage(msgText) {
    const r = state.activeResume;
    const msg = msgText.trim();
    if (!r || !msg) return;

    appendChatBubble('user', msg);
    $('wsChatInput').value = '';
    $('wsChatSendBtn').disabled = true;
    $('wsChatSendBtn').textContent = '...';

    try {
      const prevSnapshot = JSON.parse(JSON.stringify({ content: r.content, analysis: r.analysis }));
      const data = await api(`/api/resumes/${r.id}/chat`, {
        method: 'POST',
        body: JSON.stringify({ message: msg, history: state.chatHistory }),
      });

      state.chatHistory.push({ role: 'user', content: msg });
      state.chatHistory.push({ role: 'assistant', content: data.reply });
      appendChatBubble('assistant', data.reply);

      if (data.applied && data.resume) {
        state.chatUndoStack.push(prevSnapshot);
        $('wsChatUndoBtn').classList.remove('hidden');
        state.activeResume = data.resume;
        renderWorkspace();
        showToast('Resume updated in real time');
      }
    } catch (err) {
      appendChatBubble('assistant', `Error: ${err.message}`);
    } finally {
      $('wsChatSendBtn').disabled = false;
      $('wsChatSendBtn').textContent = 'Send';
    }
  }

  $('wsChatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    sendCopilotMessage($('wsChatInput').value);
  });

  document.querySelectorAll('[data-chat-prompt]').forEach((chip) => {
    chip.addEventListener('click', () => sendCopilotMessage(chip.dataset.chatPrompt));
  });

  $('wsChatUndoBtn').addEventListener('click', async () => {
    const r = state.activeResume;
    const prev = state.chatUndoStack.pop();
    if (!r || !prev) return;
    const data = await api(`/api/resumes/${r.id}`, {
      method: 'PUT',
      body: JSON.stringify({ content: prev.content, analysis: prev.analysis }),
    });
    state.activeResume = data.resume;
    if (state.chatUndoStack.length === 0) $('wsChatUndoBtn').classList.add('hidden');
    renderWorkspace();
    appendChatBubble('assistant', 'Reverted your last AI edit.');
    showToast('Reverted last AI edit');
  });

  $('wsRegenerateBtn').addEventListener('click', async () => {
    const r = state.activeResume;
    if (!r) return;
    $('wsRegenerateBtn').disabled = true;
    try {
      const data = await api(`/api/resumes/${r.id}/regenerate`, { method: 'POST' });
      state.activeResume = data.resume;
      renderWorkspace();
      showToast('Resume regenerated');
    } catch (err) {
      showToast(err.message);
    } finally {
      $('wsRegenerateBtn').disabled = false;
    }
  });

  $('wsDuplicateBtn').addEventListener('click', async () => {
    if (!state.activeResume) return;
    await duplicateResume(state.activeResume.id);
  });
  $('wsDownloadPdfBtn').addEventListener('click', () => state.activeResume && downloadExport(state.activeResume.id, 'pdf'));
  $('wsDownloadDocxBtn').addEventListener('click', () => state.activeResume && downloadExport(state.activeResume.id, 'docx'));

  /* ── Admin RBAC ───────────────────────────────────────────────────────── */
  async function loadAdminData() {
    if (!hasPerm('admin:users')) return;
    const [usersData, logsData] = await Promise.all([api('/api/admin/users'), api('/api/admin/audit-logs')]);
    const tbody = $('adminUsersTable').querySelector('tbody');
    tbody.innerHTML = (usersData.users || [])
      .map(
        (u) => `
      <tr>
        <td>${esc(u.name)}</td>
        <td>${esc(u.email)}</td>
        <td>
          <select data-role-user="${esc(u.id)}" ${u.id === state.user.id ? 'disabled' : ''}>
            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option>
            <option value="member" ${u.role === 'member' ? 'selected' : ''}>member</option>
            <option value="viewer" ${u.role === 'viewer' ? 'selected' : ''}>viewer</option>
          </select>
        </td>
        <td><span class="badge ${u.is_active ? 'badge-success' : 'badge-neutral'}">${u.is_active ? 'Active' : 'Disabled'}</span></td>
        <td>${u.resume_count}</td>
        <td>
          ${
            u.id !== state.user.id
              ? `<button class="btn btn-secondary btn-sm" data-toggle-user="${esc(u.id)}" data-active="${u.is_active}">${u.is_active ? 'Disable' : 'Enable'}</button>`
              : '<span class="muted-note">Current Admin</span>'
          }
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('[data-role-user]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        await api(`/api/admin/users/${sel.dataset.roleUser}`, {
          method: 'PATCH',
          body: JSON.stringify({ role: sel.value }),
        });
        showToast('User role updated');
        loadAdminData();
      });
    });

    tbody.querySelectorAll('[data-toggle-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextActive = btn.dataset.active !== '1';
        await api(`/api/admin/users/${btn.dataset.toggleUser}`, {
          method: 'PATCH',
          body: JSON.stringify({ is_active: nextActive }),
        });
        showToast('User status updated');
        loadAdminData();
      });
    });

    const logBody = $('adminAuditTable').querySelector('tbody');
    logBody.innerHTML = (logsData.logs || [])
      .slice(0, 30)
      .map((l) => `<tr><td>${esc(l.created_at)}</td><td>${esc(l.user_email || l.user_id || '-')}</td><td>${esc(l.action)}</td><td>${esc(l.resource_type)}</td></tr>`)
      .join('');
  }

  /* ── Boot ─────────────────────────────────────────────────────────────── */
  (async function init() {
    if (!state.token) return;
    try {
      const data = await api('/api/auth/me');
      state.user = data.user;
      await enterApp();
    } catch {
      logout();
    }
  })();
})();
