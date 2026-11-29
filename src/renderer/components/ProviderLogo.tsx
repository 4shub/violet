const logos = import.meta.glob<string>('../assets/provider-logos/*.{png,webp}', {
  eager: true,
  import: 'default',
  query: '?inline',
});

const logosById = new Map(
  Object.entries(logos).map(([path, logo]) => [
    path.slice(path.lastIndexOf('/') + 1, path.lastIndexOf('.')),
    logo,
  ]),
);

const aliases = new Map([
  ['chatgpt', 'openai'],
  ['chatgpt-plus-pro', 'openai'],
  ['openai-codex', 'openai'],
  ['cloudflare-ai-gateway', 'cloudflare'],
  ['cloudflare-workers-ai', 'cloudflare'],
  ['minimax-cn', 'minimax'],
  ['moonshotai-cn', 'moonshotai'],
  ['ollama-cloud', 'ollama'],
  ['opencode-go', 'opencode'],
  ['qwen-token-plan-cn', 'qwen-token-plan'],
  ['qwen-token-plan-individual', 'qwen-token-plan'],
  ['qwen-token-plan-individual-cn', 'qwen-token-plan'],
  ['xiaomi-token-plan-ams', 'xiaomi'],
  ['xiaomi-token-plan-cn', 'xiaomi'],
  ['xiaomi-token-plan-sgp', 'xiaomi'],
  ['zai-coding', 'zai'],
  ['zai-coding-cn', 'zai'],
]);

export function ProviderLogo({ id }: { id?: string }) {
  const baseId = id?.replace(/-oauth$/, '');
  const logo = baseId && logosById.get(aliases.get(baseId) ?? baseId);
  return (
    <span className="provider-icon" aria-hidden="true">
      {logo ? <img src={logo} alt="" /> : <span className="model-symbol" />}
    </span>
  );
}
