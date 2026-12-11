import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type RenderTask,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import './attachment-viewer.css';

GlobalWorkerOptions.workerSrc = worker;
const previous = document.querySelector<HTMLButtonElement>('#previous')!;
const next = document.querySelector<HTMLButtonElement>('#next')!;
const navigation = document.querySelector<HTMLElement>('#navigation')!;
const position = document.querySelector('#position')!;
const status = document.querySelector<HTMLElement>('#status')!;
const canvas = document.querySelector<HTMLCanvasElement>('#page')!;

let documentPdf: PDFDocumentProxy | undefined;
let rendering: RenderTask | undefined;
let activePage = 1;
let revision = 0;
async function draw(pageNumber: number) {
  const pdf = documentPdf;
  if (!pdf) return;
  const version = ++revision;
  rendering?.cancel();
  activePage = pageNumber;
  previous.disabled = pageNumber === 1;
  next.disabled = pageNumber === pdf.numPages;
  position.textContent = `Seite ${pageNumber} von ${pdf.numPages}`;
  canvas.setAttribute('aria-label', position.textContent);
  try {
    const page = await pdf.getPage(pageNumber);
    if (version !== revision) return;
    const original = page.getViewport({ scale: 1 });
    const resolution = Math.min(window.devicePixelRatio || 1, 2);
    const available = Math.min(document.documentElement.clientWidth - 24, 1080);
    const scale = Math.min(
      (available * resolution) / original.width,
      Math.sqrt(7_500_000 / (original.width * original.height)),
    );
    const viewport = page.getViewport({ scale });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    rendering = page.render({ canvas, viewport });
    await rendering.promise;
    if (version !== revision) return;
    status.hidden = true;
    canvas.hidden = false;
  } catch {
    if (version === revision) showError();
  }
}
function showError() {
  status.textContent = 'Dieses PDF konnte nicht in der Vorschau geöffnet werden.';
  status.hidden = false;
  canvas.hidden = true;
}
async function load(data: Uint8Array) {
  try {
    documentPdf = await getDocument({
      data,
      useWasm: false,
      enableXfa: false,
    }).promise;
    navigation.hidden = documentPdf.numPages < 2;
    await draw(1);
  } catch {
    showError();
  }
}
previous.addEventListener('click', () => void draw(activePage - 1));
next.addEventListener('click', () => void draw(activePage + 1));
let resize: ReturnType<typeof setTimeout>;
window.addEventListener('resize', () => {
  clearTimeout(resize);
  resize = setTimeout(() => void draw(activePage), 120);
});
type PreviewWindow = Window & {
  reluvoShowPdf?: (base64: string) => void;
  ReactNativeWebView?: { postMessage: (message: string) => void };
};
const view: PreviewWindow = window;
view.reluvoShowPdf = (base64) => {
  try {
    const binary = atob(base64);
    void load(Uint8Array.from(binary, (character) => character.charCodeAt(0)));
  } catch {
    showError();
  }
};
let accepted = false;
window.addEventListener('message', (event) => {
  if (
    accepted ||
    window.parent === window ||
    event.source !== window.parent ||
    event.origin !== location.origin ||
    event.data?.type !== 'reluvo:pdf' ||
    !(event.data.bytes instanceof ArrayBuffer)
  )
    return;
  accepted = true;
  void load(new Uint8Array(event.data.bytes));
});
view.ReactNativeWebView?.postMessage('reluvo:pdf-ready');

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && window.parent !== window) {
    event.preventDefault();
    window.parent.postMessage('reluvo:pdf-close', window.location.origin);
  }
});
