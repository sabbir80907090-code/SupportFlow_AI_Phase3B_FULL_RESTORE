# Copilot: guarded AI read-tool selection

Base: main af7207e41e763bc39bd71616600e959121b02d6f.

The existing configured Gemini, OpenAI and Anthropic provider integration can
interpret commands, but its previous output schema supported only message
previews, stock-out previews and clarification. Ordinary natural-language
business questions could therefore fall back to a Business Tools suggestion.

## Behavior

The provider may now select one of 14 enumerated read tools: product count/list/
detail, customer count, order count/status/report, Knowledge article count/list/
detail/source filenames, Inbox conversation/message counts and chat analysis.
The model receives the user's command and tool descriptions, not query results,
chat transcripts, stored article text or the API-key value in its prompt.
Provider credentials remain encrypted at rest and server-only.

Simple count/list questions still bypass the model. Common named-workspace
suffixes are checked against the authenticated selected business name, including
the reported question "কয় টি product আছে maxxn এ". If the name does not match,
the app requests confirmation or a workspace switch and does not query an
unrelated workspace. Every model-selected action accepts only specific validated
parameters, never a business ID, SQL, result values or write actions. The server
queries the existing authenticated user client under RLS, with explicit
business_id boundaries. Exact IDs/names must be copied from the user's command.
Relative dates and unsupported filters require clarification, not substitution
with unrelated totals. Product stock counts distinguish unknown and zero stock;
confirmed order value is not actual revenue/payment.

The existing owner/admin/agent gate, signed write previews, approval RPCs and
customer message delivery are unchanged. No migrations, credential changes,
RLS changes or external provider calls are needed to test with mocks.

## Validation / release

```powershell
npm ci
npm run typecheck
node --test tests/*.test.mjs
npm run build
```

Local Node native stripping: 38 targeted tests passed; all three configured
provider request shapes verified with mock responses. CI covers the actual
mocked authenticated POST route and full test suite. No real API keys or
customer data used for tests. Real provider results and authenticated browser
QA require an approved deployment/disposable workspace. This is one-turn
read-tool selection, not unlimited arbitrary queries or retained chat memory.
No production deployment until separate approval.
