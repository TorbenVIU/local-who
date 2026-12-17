import { DEFAULT_OPTIONS, toSearch, type MockOptions, type Theme } from './options.ts';
import { SCENARIOS, type ScenarioId } from './scenarios.ts';

const STORAGE_KEY = 'localwho-mock:shell';
const WIDTHS = [320, 360, 420, 520, 720];

interface ShellState extends MockOptions {
  width: number;
}

function loadState(): ShellState {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<ShellState>;
    return { ...DEFAULT_OPTIONS, width: 360, ...stored };
  } catch {
    return { ...DEFAULT_OPTIONS, width: 360 };
  }
}

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} missing in mock/index.html`);
  return found as T;
}

const state = loadState();
const frame = element<HTMLDivElement>('frame');
const panel = element<HTMLIFrameElement>('panel');
const scenario = element<HTMLSelectElement>('scenario');
const theme = element<HTMLSelectElement>('theme');
const permission = element<HTMLInputElement>('permission');
const previews = element<HTMLInputElement>('previews');
const widths = element<HTMLDivElement>('widths');
const widthLabel = element<HTMLSpanElement>('width-label');
const logList = element<HTMLOListElement>('log');

function save(): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function reloadPanel(): void {
  save();
  document.documentElement.style.colorScheme = state.theme === 'system' ? '' : state.theme;
  panel.src = `panel.html?${toSearch(state)}`;
}

for (const [id, label] of Object.entries(SCENARIOS)) {
  scenario.add(new Option(label, id, false, id === state.scenario));
}
theme.value = state.theme;
permission.checked = state.permission;
previews.checked = state.previews;
frame.style.width = `${state.width}px`;

scenario.addEventListener('change', () => {
  state.scenario = scenario.value as ScenarioId;
  reloadPanel();
});
theme.addEventListener('change', () => {
  state.theme = theme.value as Theme;
  reloadPanel();
});
permission.addEventListener('change', () => {
  state.permission = permission.checked;
  reloadPanel();
});
previews.addEventListener('change', () => {
  state.previews = previews.checked;
  reloadPanel();
});
element<HTMLButtonElement>('reload').addEventListener('click', reloadPanel);
element<HTMLButtonElement>('reset').addEventListener('click', () => {
  localStorage.removeItem('localwho-mock:local');
  reloadPanel();
});

for (const width of WIDTHS) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = String(width);
  button.addEventListener('click', () => {
    frame.style.width = `${width}px`;
  });
  widths.append(button);
}

new ResizeObserver(() => {
  state.width = Math.round(frame.getBoundingClientRect().width);
  widthLabel.textContent = `${state.width} px`;
  save();
}).observe(frame);

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  const data = event.data as { source?: string; text?: string } | null;
  if (event.origin !== window.location.origin || data?.source !== 'localwho-mock') return;
  const item = document.createElement('li');
  item.textContent = `${new Date().toLocaleTimeString('de-CH')}  ${data.text ?? ''}`;
  logList.prepend(item);
});

reloadPanel();
