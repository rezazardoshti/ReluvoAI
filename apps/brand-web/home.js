const showcase = document.querySelector('[data-home-showcase]');
const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
const slides = Array.from(showcase.querySelectorAll('.home-flow'));
const controls = showcase.querySelector('.home-showcase-controls');
const selectors = Array.from(showcase.querySelectorAll('.home-showcase-select button'));
const toggle = showcase.querySelector('.home-showcase-toggle');
let active = 0;
let playing = !motionPreference.matches;
let timer;

function showExample(index) {
  slides[active].removeAttribute('data-active');
  slides[active].setAttribute('aria-hidden', 'true');
  selectors[active].setAttribute('aria-pressed', 'false');
  active = index;
  slides[active].setAttribute('data-active', '');
  slides[active].removeAttribute('aria-hidden');
  selectors[active].setAttribute('aria-pressed', 'true');
}

function updatePlayback() {
  window.clearInterval(timer);
  toggle.textContent = playing ? 'Wechsel pausieren' : 'Wechsel starten';
  if (playing && !document.hidden) {
    timer = window.setInterval(() => showExample((active + 1) % slides.length), 2000);
  }
}

selectors.forEach((button, index) => {
  button.addEventListener('click', () => {
    playing = false;
    showExample(index);
    updatePlayback();
  });
});

toggle.addEventListener('click', () => {
  playing = !playing;
  updatePlayback();
});

document.addEventListener('visibilitychange', updatePlayback);
motionPreference.addEventListener('change', (event) => {
  if (event.matches) {
    playing = false;
    updatePlayback();
  }
});

controls.hidden = false;
updatePlayback();
