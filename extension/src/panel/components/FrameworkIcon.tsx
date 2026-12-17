import { FRAMEWORK_LABELS, type Framework } from '@localwho/shared';

const GLYPHS: Record<Exclude<Framework, 'unknown'>, string> = {
  next: 'N',
  vite: 'V',
  storybook: 'S',
  spfx: 'SP',
  astro: 'A',
  nuxt: 'Nx',
};

export function frameworkLabel(framework: Framework, tool: string | null): string {
  return framework === 'unknown' && tool ? tool : FRAMEWORK_LABELS[framework];
}

export function FrameworkIcon({
  framework,
  tool,
  size = 'small',
}: {
  framework: Framework;
  tool: string | null;
  size?: 'small' | 'large';
}) {
  const glyph = framework === 'unknown' ? (tool?.[0]?.toUpperCase() ?? '?') : GLYPHS[framework];
  return (
    <span
      class={`fw-icon fw-${framework} fw-icon-${size}`}
      title={frameworkLabel(framework, tool)}
      aria-hidden="true"
    >
      {glyph}
    </span>
  );
}
