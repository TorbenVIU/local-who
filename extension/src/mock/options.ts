import { SCENARIOS, type ScenarioId } from './scenarios.ts';

export type Theme = 'system' | 'light' | 'dark';

export interface MockOptions {
  scenario: ScenarioId;
  theme: Theme;
  /** Whether the optional `<all_urls>` permission for screenshots counts as granted. */
  permission: boolean;
  /** Whether fake screenshots are seeded into the preview cache. */
  previews: boolean;
}

export const DEFAULT_OPTIONS: MockOptions = {
  scenario: 'default',
  theme: 'system',
  permission: true,
  previews: true,
};

export function parseOptions(search: string): MockOptions {
  const params = new URLSearchParams(search);
  const scenario = params.get('scenario') ?? '';
  const theme = params.get('theme');
  return {
    scenario: scenario in SCENARIOS ? (scenario as ScenarioId) : DEFAULT_OPTIONS.scenario,
    theme: theme === 'light' || theme === 'dark' ? theme : 'system',
    permission: params.get('permission') !== '0',
    previews: params.get('previews') !== '0',
  };
}

export function toSearch(options: MockOptions): string {
  return new URLSearchParams({
    scenario: options.scenario,
    theme: options.theme,
    permission: options.permission ? '1' : '0',
    previews: options.previews ? '1' : '0',
  }).toString();
}
