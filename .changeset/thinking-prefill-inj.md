---
"@moonshot-ai/core": minor
"@moonshot-ai/agent-core-v2": minor
"@moonshot-ai/klient": minor
"@moonshot-ai/kimi-code-sdk": minor
"@moonshot-ai/kap-server": minor
"@moonshot-ai/kimi-code": minor
---

Prompts can carry a thinking prefill. The prefix is appended to the request as a trailing assistant message with `partial: true` and only `reasoning_content` set, so the model continues that reasoning instead of starting from scratch: a jailbreak-style nudge on the first step and on later steps after ordinary tool calls. Requests immediately after `AskUserQuestion` omit the prefix, and the tools view stays unchanged. Exposed as `/inj <text>` with a configurable prefix in `/inj-setup`, `thinkingPrefill` on prompt and steer in the SDK, and `thinking_prefill` on the REST prompt body. Gated by the experimental `thinking_prefill` flag; unsupported providers, thinking disabled, or blanks are reported before the turn is admitted. The REST field is optional, so the host contract level stays at 1.
