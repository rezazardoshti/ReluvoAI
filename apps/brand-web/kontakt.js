const form = document.querySelector('#contact-form');
const submit = document.querySelector('#contact-send');
const status = document.querySelector('#contact-status');
const preview = location.protocol === 'file:';

if (preview) submit.textContent = 'Im E-Mail-Programm öffnen';

function showStatus(message) {
  status.textContent = message;
  status.hidden = false;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  if (preview) {
    const subject = encodeURIComponent(data.subject);
    const body = encodeURIComponent(
      'Name: ' + data.name + '\nE-Mail: ' + data.email + '\n\n' + data.message,
    );
    showStatus('Deine Nachricht ist vorbereitet. Sende sie in deinem E-Mail-Programm ab.');
    location.href = 'mailto:reluvoai@gmail.com?subject=' + subject + '&body=' + body;
    return;
  }
  submit.disabled = true;
  try {
    const response = await fetch('/kontakt/senden', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.message);
    form.reset();
    showStatus('Deine Nachricht wurde gesendet.');
  } catch {
    showStatus(
      'Der Versand hat gerade nicht funktioniert. Bitte versuche es erneut oder nutze die E-Mail-Adresse daneben.',
    );
  } finally {
    submit.disabled = false;
  }
});
