// Vue « Nouvelle inscription » : assistant en 4 étapes, utilisable hors-ligne.
import { esc, icon, toast, fmtDate } from '../ui.js';
import { bindCascade } from '../geo.js';
import {
  sectionIdentite, sectionLocalisation, sectionContact, sectionCivique, sectionOrganisation,
  enhance, collect, showErrors, quickCheck,
} from '../member-fields.js';
import { formatPhone, ageFrom } from '../schema.js';
import * as outbox from '../outbox.js';
import { memberCard } from '../card.js';
import { state } from './app.js';

const STEPS = [
  {
    id: 'identite', title: 'Identité', icon: 'user', desc: 'État civil du membre.',
    html: () => sectionIdentite(),
    fields: ['prenom', 'nom', 'sexe', 'date_naissance', 'nb_enfants'],
  },
  {
    id: 'lieu', title: 'Localisation & contact', icon: 'pin', desc: 'Lieu de résidence et moyens de le joindre.',
    html: () => `${sectionLocalisation()}<h4 class="subhead">Contact</h4>${sectionContact()}`,
    fields: ['region', 'departement', 'commune', 'telephone', 'telephone2', 'email'],
  },
  {
    id: 'civique', title: 'Électeur & organisation', icon: 'vote', desc: 'Situation électorale et engagement dans l’organisation.',
    html: () => `${sectionCivique()}<h4 class="subhead">Organisation & profil</h4>${sectionOrganisation()}`,
    fields: ['carte_electeur', 'cni', 'urgence_tel'],
  },
  {
    id: 'review', title: 'Vérification', icon: 'check', desc: 'Relisez la fiche avec le membre avant de valider.',
    html: () => `<div class="review" id="review"></div>
      <div class="consent" data-field="consentement">
        <label class="check"><input type="checkbox" name="consentement">
        <span>Le membre accepte que ses données soient enregistrées et traitées par l’organisation Akhlou Badar
        pour la gestion de ses membres. Elles ne seront ni vendues ni cédées à des tiers.</span></label>
      </div>`,
    fields: ['consentement'],
  },
];

let syncHandlersBound = false;

export async function render(view) {
  view.innerHTML = `
    <div class="view-head"><div><h1>Nouvelle inscription</h1>
      <p>${state.offline ? 'Mode hors-ligne : la fiche sera envoyée au retour de la connexion.' : 'Fiche d’un nouveau membre. Elle sera validée par un responsable.'}</p></div></div>
    <div class="outbox" id="outbox" hidden></div>
    <section class="wizard card" id="wizard">
      <ol class="stepper" id="stepper">${STEPS.map((s, i) => `
        <li data-i="${i}"><span class="num">${i + 1}</span><span class="lbl">${s.title}</span></li>`).join('')}</ol>
      <form id="member-form" novalidate autocomplete="off">
        <div class="steps">${STEPS.map((s, i) => `
          <section class="step" data-step="${i}" aria-labelledby="st-${s.id}">
            <div class="step-head"><span class="ico-wrap">${icon(s.icon)}</span>
              <div><h3 id="st-${s.id}">${s.title}</h3><p>${s.desc}</p></div></div>
            ${s.html()}
          </section>`).join('')}</div>
        <footer class="wizard-nav">
          <button type="button" class="btn btn-ghost" id="prev-btn">Précédent</button>
          <span class="step-count" id="step-count"></span>
          <button type="button" class="btn btn-primary" id="next-btn">Continuer</button>
          <button type="submit" class="btn btn-primary" id="submit-btn" hidden>Enregistrer l’inscription</button>
        </footer>
      </form>
    </section>
    <section class="success card" id="success" hidden aria-live="polite"></section>`;

  const $ = (sel) => view.querySelector(sel);
  const form = $('#member-form');
  const stepper = $('#stepper');
  const prevBtn = $('#prev-btn');
  const nextBtn = $('#next-btn');
  const submitBtn = $('#submit-btn');
  let current = 0;

  enhance(form);
  const cascade = await bindCascade($('#f-region'), $('#f-departement'), $('#f-commune'));

  function go(i) {
    current = Math.max(0, Math.min(STEPS.length - 1, i));
    view.querySelectorAll('.step').forEach((s, j) => s.classList.toggle('active', j === current));
    stepper.querySelectorAll('li').forEach((li, j) => {
      li.classList.toggle('active', j === current);
      li.classList.toggle('done', j < current);
      li.querySelector('.num').innerHTML = j < current ? icon('check') : String(j + 1);
    });
    prevBtn.style.visibility = current === 0 ? 'hidden' : 'visible';
    const last = current === STEPS.length - 1;
    nextBtn.hidden = last;
    submitBtn.hidden = !last;
    $('#step-count').textContent = `Étape ${current + 1} sur ${STEPS.length}`;
    if (last) renderReview();
    const wiz = $('#wizard');
    if (wiz.getBoundingClientRect().top < 0) wiz.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function validateStep(i) {
    const data = collect(form);
    const errs = quickCheck(data, STEPS[i].fields);
    if (STEPS[i].id === 'identite' && data.date_naissance) {
      const a = ageFrom(data.date_naissance);
      if (a == null || a < 0 || a > 120) errs.date_naissance = 'Date de naissance invalide.';
    }
    if (STEPS[i].id === 'review' && !data.consentement) errs.consentement = 'Le consentement du membre est nécessaire.';
    const first = showErrors(form, errs);
    if (first) {
      first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      first.querySelector('input, select, textarea')?.focus({ preventScroll: true });
      return false;
    }
    return true;
  }

  function renderReview() {
    const d = collect(form);
    const row = (k, val) => (val ? `<dt>${k}</dt><dd>${esc(val)}</dd>` : '');
    const block = (title, step, rows) => `
      <div class="review-block"><h4>${title}<button type="button" data-goto="${step}">Modifier</button></h4><dl>${rows}</dl></div>`;
    const age = ageFrom(d.date_naissance);
    $('#review').innerHTML = [
      block('Identité', 0,
        row('Nom', `${d.prenom} ${d.nom}`) + row('Sexe', d.sexe === 'F' ? 'Femme' : d.sexe === 'M' ? 'Homme' : '') +
        row('Naissance', d.date_naissance ? `${fmtDate(d.date_naissance)} (${age} ans)` : '') +
        row('Lieu', d.lieu_naissance) + row('Situation', d.situation_matrimoniale)),
      block('Localisation & contact', 1,
        row('Région', d.region) + row('Département', d.departement) + row('Commune', d.commune) +
        row('Quartier', d.quartier) + row('Téléphone', `+221 ${formatPhone(d.telephone)}${d.whatsapp ? ' · WhatsApp' : ''}`) +
        row('E-mail', d.email)),
      block('Électeur', 2,
        row('Carte électeur', d.sans_carte ? 'Pas encore de carte' : d.carte_electeur) + row('CNI', d.cni) +
        row('Lieu de vote', [d.lieu_vote, d.bureau_vote && `bureau ${d.bureau_vote}`].filter(Boolean).join(' · '))),
      block('Organisation', 2,
        row('Section', d.section) + row('Fonction', d.fonction) + row('Profession', d.profession) +
        row('Instruction', d.niveau_instruction) + row('Urgence', [d.urgence_nom, d.urgence_tel && formatPhone(d.urgence_tel)].filter(Boolean).join(' · '))),
    ].join('');
  }

  $('#review').addEventListener('click', (e) => {
    const b = e.target.closest('[data-goto]');
    if (b) go(Number(b.dataset.goto));
  });
  prevBtn.addEventListener('click', () => go(current - 1));
  nextBtn.addEventListener('click', () => { if (validateStep(current)) go(current + 1); });
  stepper.addEventListener('click', (e) => {
    const li = e.target.closest('li');
    if (li && Number(li.dataset.i) < current) go(Number(li.dataset.i));
  });
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && current < STEPS.length - 1) {
      e.preventDefault();
      nextBtn.click();
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    for (let i = 0; i < STEPS.length; i++) {
      if (!validateStep(i)) { if (i !== current) { go(i); validateStep(i); } return; }
    }
    const data = collect(form);
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="spinner"></span> Envoi…';
    try {
      let res;
      try {
        res = await fetch('/api/inscriptions', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
          body: JSON.stringify(data),
        });
      } catch {
        await saveOffline(data);
        return;
      }
      const body = await res.json().catch(() => ({}));
      if (res.ok) return showSuccess({ ...data, ...body });
      if (res.status === 401) {
        // Session expirée : la fiche est conservée sur l'appareil.
        await saveOffline(data);
        toast('Session expirée : la fiche est conservée. Reconnectez-vous pour l’envoyer.', 'err');
        return;
      }
      if (body.fields) {
        const idx = STEPS.findIndex((s) => Object.keys(body.fields).some((f) => s.fields.includes(f) || s.html().includes(`name="${f}"`)));
        if (idx >= 0) go(idx);
        showErrors(form, body.fields);
      }
      toast(body.error || 'L’inscription a échoué.', 'err');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Enregistrer l’inscription';
    }
  });

  async function saveOffline(data) {
    await outbox.enqueue(data);
    try {
      const reg = await navigator.serviceWorker?.ready;
      await reg?.sync?.register('akb-outbox');
    } catch { /* Background Sync non pris en charge : envoi au retour en ligne */ }
    showSuccess(data, true);
    refreshOutbox();
  }

  function showSuccess(m, offline = false) {
    const el = $('#success');
    $('#wizard').hidden = true;
    el.hidden = false;
    el.innerHTML = `
      <div class="success-icon ${offline ? 'pending' : ''}">${icon(offline ? 'wifiOff' : 'check')}</div>
      <h2>${offline ? 'Fiche enregistrée sur l’appareil' : `${esc(m.prenom)} ${esc(m.nom)} est inscrit(e)`}</h2>
      <p>${offline
        ? 'Elle sera envoyée automatiquement dès le retour de la connexion.'
        : 'L’inscription est enregistrée et attend la validation d’un responsable. Communiquez le matricule au membre.'}</p>
      ${memberCard(m)}
      <div class="success-actions">
        ${offline ? '' : `<button class="btn" id="print-btn">${icon('printer')} Imprimer la carte</button>`}
        <button class="btn btn-primary" id="again-btn">${icon('plus')} Inscrire un autre membre</button>
      </div>`;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.querySelector('#print-btn')?.addEventListener('click', () => {
      document.body.classList.add('print-success');
      print();
      document.body.classList.remove('print-success');
    });
    el.querySelector('#again-btn').addEventListener('click', reset);
  }

  function reset() {
    form.reset();
    form.querySelector('[name="photo"]').value = '';
    form.querySelector('.photo-preview').hidden = true;
    form.querySelector('.photo-empty').hidden = false;
    form.querySelector('.photo-remove').hidden = true;
    form.querySelector('[name="carte_electeur"]').disabled = false;
    cascade.set({});
    showErrors(form, {});
    $('#success').hidden = true;
    $('#wizard').hidden = false;
    go(0);
  }

  function fill(p) {
    for (const [k, val] of Object.entries(p)) {
      const el = form.elements.namedItem(k);
      if (!el || ['region', 'departement', 'commune'].includes(k)) continue;
      if (el instanceof RadioNodeList) { for (const r of el) r.checked = r.value === val; }
      else if (el.type === 'checkbox') el.checked = Boolean(val);
      else el.value = val ?? '';
    }
    cascade.set(p);
    if (p.photo) {
      const img = form.querySelector('.photo-preview');
      img.src = p.photo; img.hidden = false;
      form.querySelector('.photo-empty').hidden = true;
      form.querySelector('.photo-remove').hidden = false;
    }
    form.querySelector('[name="carte_electeur"]').disabled = Boolean(p.sans_carte);
  }

  // ---- File hors-ligne ----
  async function refreshOutbox() {
    const box = $('#outbox');
    if (!box) return;
    let items = [];
    try { items = await outbox.list(); } catch { /* IndexedDB indisponible */ }
    box.hidden = !items.length;
    if (!items.length) return;
    const waiting = items.filter((i) => !i.error).length;
    box.innerHTML = `
      <div class="outbox-head">${icon('upload')}
        <span class="grow">${waiting ? `${waiting} inscription(s) en attente d’envoi` : 'Inscriptions à corriger'}</span>
        ${waiting ? `<button class="btn btn-sm" id="sync-btn">${icon('refresh')} Envoyer maintenant</button>` : ''}
      </div>
      ${items.filter((i) => i.error).map((i) => `
        <div class="outbox-item" data-id="${i.id}">
          <strong>${esc(i.payload.prenom)} ${esc(i.payload.nom)}</strong>
          <span class="tiny">${fmtDate(i.created_at)}</span>
          <span style="flex:1"></span>
          <button class="btn btn-sm" data-act="edit">${icon('edit')} Corriger</button>
          <button class="btn btn-sm btn-danger-ghost" data-act="del" aria-label="Supprimer">${icon('trash')}</button>
          <span class="err">${esc(i.error)}</span>
        </div>`).join('')}`;
  }

  $('#outbox').addEventListener('click', async (e) => {
    if (e.target.closest('#sync-btn')) return sync(true);
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = Number(b.closest('[data-id]').dataset.id);
    const item = (await outbox.list()).find((i) => i.id === id);
    if (!item) return;
    if (b.dataset.act === 'edit') {
      reset();
      fill(item.payload);
      await outbox.remove(id);
      toast('Corrigez les informations puis validez à nouveau.');
    } else {
      await outbox.remove(id);
    }
    refreshOutbox();
  });

  async function sync(manual = false) {
    if (!navigator.onLine) { if (manual) toast('Toujours hors-ligne.', 'err'); return; }
    try {
      const { sent, failed, needsLogin } = await outbox.flush();
      if (sent) toast(`${sent} inscription(s) hors-ligne envoyée(s).`, 'ok');
      if (needsLogin && manual) toast('Reconnectez-vous pour envoyer les fiches en attente.', 'err');
      if (failed && manual) toast('Certaines inscriptions doivent être corrigées.', 'err');
    } catch { /* réessai plus tard */ }
    refreshOutbox();
  }
  view.syncOutbox = sync;

  if (!syncHandlersBound) {
    syncHandlersBound = true;
    addEventListener('online', () => document.getElementById('view')?.syncOutbox?.());
    navigator.serviceWorker?.addEventListener('message', (e) => {
      if (e.data?.type === 'outbox-synced') {
        toast(`${e.data.sent} inscription(s) hors-ligne envoyée(s).`, 'ok');
        document.getElementById('view')?.syncOutbox?.();
      }
    });
  }

  go(0);
  refreshOutbox();
  if (!state.offline) sync();
}
