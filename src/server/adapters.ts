import type { ProviderProtocol } from '../shared/types.js';
import type { ProviderAdapter } from './providers/base.js';
import { OpenAiCompatAdapter } from './providers/openaiCompat.js';
import { AnthropicAdapter } from './providers/anthropic.js';
import { GeminiAdapter } from './providers/gemini.js';

export function getAdapter(protocol: ProviderProtocol): ProviderAdapter {
  switch (protocol) {
    case 'openai-compatible': return new OpenAiCompatAdapter();
    case 'anthropic': return new AnthropicAdapter();
    case 'gemini': return new GeminiAdapter();
  }
}

export const PROVIDER_PRESETS: {
  id: string; name: string; protocol: ProviderProtocol; baseUrl: string; notes: string;
}[] = [
  { id: 'nvidia-nim', name: 'NVIDIA NIM', protocol: 'openai-compatible', baseUrl: 'https://integrate.api.nvidia.com/v1', notes: 'Vision models such as nvidia/nemotron-* accept image_url per NIM docs. Verify per model.' },
  { id: 'moonshot', name: 'Moonshot / Kimi API', protocol: 'openai-compatible', baseUrl: 'https://api.moonshot.ai/v1', notes: 'vision-capable models include moonshot-v1-*-vision-preview. Verify per model.' },
  { id: 'zai', name: 'Z.ai / GLM API', protocol: 'openai-compatible', baseUrl: 'https://api.z.ai/api/paas/v4', notes: 'GLM-4V / glm-4.6v accept image input. Verify per model.' },
  { id: 'openrouter', name: 'OpenRouter', protocol: 'openai-compatible', baseUrl: 'https://openrouter.ai/api/v1', notes: 'Multi-provider aggregator; vision support depends on the selected model.' },
  { id: 'openai', name: 'OpenAI', protocol: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', notes: 'GPT-4o / GPT-4.1 vision-capable models accept image_url input.' },
  { id: 'lmstudio', name: 'LM Studio (local)', protocol: 'openai-compatible', baseUrl: 'http://127.0.0.1:1234/v1', notes: 'Local; any API key value acceptable depending on server settings.' },
  { id: 'ollama', name: 'Ollama (OpenAI-compatible)', protocol: 'openai-compatible', baseUrl: 'http://127.0.0.1:11434/v1', notes: 'Requires a vision model such as llava / llama3.2-vision.' },
  { id: 'anthropic', name: 'Anthropic Messages API', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com', notes: 'Claude 3+ models accept base64 image blocks.' },
  { id: 'gemini', name: 'Google Gemini API', protocol: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', notes: 'Gemini 1.5/2.x vision models accept inline_data images.' },
];
