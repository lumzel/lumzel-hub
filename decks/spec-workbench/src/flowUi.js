import { t } from './i18n.js';

const VERDICT_LABELS = {
  changes: 'flowReviewChanges',
  pass: 'flowReviewPass',
  unknown: 'flowReviewUnknown',
  legacy: 'flowReviewUnknown',
  hold: 'flowReviewHold',
};

function canRepair(review) {
  return review?.canRepair || review?.canAssess;
}

function configureRepairButton(button, review, disabled = false) {
  button.textContent = t(review.canAssess ? 'flowAssess' : 'flowRepair');
  button.title = t(review.canAssess ? 'flowAssessHint' : 'flowRepairHint');
  button.disabled = disabled || Boolean(review.disabled) || typeof review.onRepair !== 'function';
  button.onclick = () => {
    if (!button.disabled) review.onRepair();
  };
}

export function createRepairButton(review) {
  if (!canRepair(review)) return null;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'act flow-repair';
  configureRepairButton(button, review);
  return button;
}

export function renderFlow({ featureId, options, onChange, busy, message, review, preview }) {
  const root = document.getElementById('feature-flow');
  root.hidden = !featureId;
  if (!featureId) return;

  const toggle = document.getElementById('flow-toggle');
  const settings = document.getElementById('flow-settings');
  if (root.dataset.featureId !== featureId) {
    root.dataset.featureId = featureId;
    settings.hidden = true;
  }
  toggle.setAttribute('aria-expanded', String(!settings.hidden));
  toggle.onclick = () => {
    settings.hidden = !settings.hidden;
    toggle.setAttribute('aria-expanded', String(!settings.hidden));
  };

  let enabled = 0;
  for (const input of settings.querySelectorAll('[data-flow-step]')) {
    const key = input.dataset.flowStep;
    input.checked = options?.[key] === true;
    input.disabled = Boolean(preview);
    input.onchange = () => {
      if (!input.disabled) onChange(key, input.checked);
    };
    if (input.checked) enabled += 1;
  }
  document.getElementById('flow-count').textContent = enabled ? t('flowEnabled', { n: enabled }) : t('flowOff');
  root.classList.toggle('has-flow-steps', enabled > 0);
  root.classList.toggle('flow-busy', Boolean(busy));
  document.getElementById('flow-preview-hint').hidden = !preview;

  const status = document.getElementById('flow-message');
  if (status.textContent !== (message || '')) status.textContent = message || '';

  const reviewArea = document.getElementById('flow-review');
  const verdict = document.getElementById('flow-verdict');
  const verdictKey = VERDICT_LABELS[review?.verdict];
  reviewArea.hidden = !verdictKey;
  verdict.dataset.verdict = review?.verdict || '';
  const verdictText = verdictKey ? t(verdictKey) : '';
  if (verdict.textContent !== verdictText) verdict.textContent = verdictText;

  const repair = document.getElementById('flow-repair');
  repair.hidden = !canRepair(review);
  document.getElementById('flow-repair-hint').hidden = repair.hidden;
  document.getElementById('flow-repair-hint').textContent = t(review?.canAssess ? 'flowAssessHint' : 'flowRepairHint');
  if (repair.hidden) repair.onclick = null;
  else configureRepairButton(repair, review, busy || preview);
}
