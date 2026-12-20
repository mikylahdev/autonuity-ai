---
{
  "id": "human-oversight-checklist",
  "title": "Human oversight checklist for AI agents",
  "summary": "Twenty-three practical questions for anyone deploying an AI agent, from permissions and approvals to logs, testing and incidents, mapped to public frameworks.",
  "topic": "oversight",
  "level": "intermediate",
  "format": "checklist",
  "evidence": "educational",
  "status": "draft",
  "order": 4,
  "author": "AUTONUITY",
  "tags": ["checklist", "oversight", "approvals", "logging", "governance", "download"],
  "related": ["what-is-agentic-ai", "nist-ai-rmf", "governing-agentic-ai"],
  "ai_assistance": "Drafted with AI assistance under human direction, drawing on the frameworks listed below. This is an early draft published for feedback; awaiting founder review before publication.",
  "sources": [
    {"title": "AI Risk Management Framework", "publisher": "NIST", "date": "January 26, 2023", "url": "https://www.nist.gov/itl/ai-risk-management-framework", "type": "guidance", "verified": "2026-12-07"},
    {"title": "OECD AI Principles overview", "publisher": "OECD.AI", "date": "2019, updated 2024", "url": "https://oecd.ai/en/ai-principles", "type": "principles", "verified": "2026-12-07"},
    {"title": "Voluntary Code of Conduct on the Responsible Development and Management of Advanced Generative AI Systems", "publisher": "ISED Canada", "date": "September 2023", "url": "https://ised-isde.canada.ca/site/ised/en/voluntary-code-conduct-responsible-development-and-management-advanced-generative-ai-systems", "type": "guidance", "verified": "2026-12-07"},
    {"title": "Visibility into AI Agents", "publisher": "Chan et al., arXiv:2401.13138 (ACM FAccT 2024)", "date": "2024", "url": "https://arxiv.org/abs/2401.13138", "type": "paper", "verified": "2026-12-07"},
    {"title": "Practices for Governing Agentic AI Systems", "publisher": "OpenAI", "date": "December 14, 2023", "url": "https://openai.com/index/practices-for-governing-agentic-ai-systems/", "type": "industry", "verified": "2026-12-07"},
    {"title": "Regulation (EU) 2024/1689 (Artificial Intelligence Act)", "publisher": "EUR-Lex", "date": "June 13, 2024", "url": "https://eur-lex.europa.eu/eli/reg/2024/1689/oj", "type": "law", "verified": "2026-12-07"}
  ]
}
---
An AI agent is only as trustworthy as the oversight around it. This checklist gathers the questions we think every organization should be able to answer before, and after, an agent starts acting on its behalf. Work through it with the people who build the agent, the people who will supervise it and the people its actions affect.

> [!NOTE] How to use this checklist
> This is an educational resource, not a certification, and completing it doesn't guarantee compliance with any law or standard. Treat each unchecked item as a question to discuss, not a box to tick. To save it, print this page or choose “Save as PDF” in your browser's print dialog.

## 1. Purpose and accountability

- [ ] We have written down what the agent is for, and what it must never do.
- [ ] A named person is accountable for the agent's actions and has the authority to change or stop it.
- [ ] We know who is affected by the agent's actions, inside and outside the organization.

## 2. Permissions and boundaries

- [ ] The agent has only the access its task requires ([least privilege](/resources/glossary/#term-least-privilege)), and access expires when the task ends.
- [ ] We have separated the actions it may take alone from the actions that need approval.
- [ ] Hard limits are in place: spending, the number of messages it can send, and the data it can read or change.
- [ ] Irreversible actions, such as deleting, paying, publishing or sending outside the organization, are blocked unless a person approves them.

## 3. Approvals and escalation

- [ ] Every action that needs approval reaches a person who can actually judge it.
- [ ] Approvers see what they need to decide: the proposed action, the reason for it and its likely effects.
- [ ] We watch for approval fatigue. If approvals become automatic, we redesign the process rather than ask people to try harder.
- [ ] The agent knows when to stop and ask: when it is uncertain, when the stakes are high, or when a request is unusual.

## 4. Monitoring and records

- [ ] Every action is logged with the time, the inputs, the result and who approved it.
- [ ] People review a sample of the agent's actions regularly, not only its failures.
- [ ] Someone can pause or stop the agent immediately, and knows how.

## 5. Testing, before and after launch

- [ ] We tested the agent on realistic tasks, including deliberate attempts to misuse it ([red teaming](/resources/glossary/#term-red-teaming)).
- [ ] We tested what happens when its tools fail, or when content it reads contains hidden instructions ([prompt injection](/resources/glossary/#term-prompt-injection)).
- [ ] We test again after any change to the model, the tools or the instructions.

## 6. Incidents and learning

- [ ] We have defined what counts as an incident, and anyone can report one easily.
- [ ] We can reverse or correct the agent's actions, or we know which ones cannot be undone.
- [ ] We review incidents openly, without blame, and update this checklist from what we learn.

## 7. People and transparency

- [ ] People are told when they are dealing with an agent rather than a person.
- [ ] The people who supervise the agent are trained, including on [automation bias](/resources/glossary/#term-automation-bias).
- [ ] People affected by the agent's actions have a way to question them and reach a human.

## How this maps to public frameworks

None of these questions is new on its own. They echo ideas found across leading frameworks:

| Checklist section | Related ideas in public frameworks |
|---|---|
| Purpose and accountability | The “govern” and “map” functions of the NIST AI Risk Management Framework;[^1] the OECD's accountability principle[^2] |
| Permissions, approvals and escalation | Canada's voluntary code includes human oversight and monitoring among its outcomes;[^3] the EU AI Act sets human-oversight requirements for high-risk systems[^6] |
| Monitoring and records | Agent identifiers, real-time monitoring and activity logs, proposed in *Visibility into AI Agents*[^4] |
| Testing | The “measure” function of the NIST AI RMF[^1] |
| Incidents and the ability to stop | The “manage” function of the NIST AI RMF;[^1] the ability to interrupt agents, discussed in OpenAI's governance white paper[^5] |

> [!TIP] Help us improve it
> This is an early draft. If you use it, [tell us what was missing or unclear](/community/contribute/).
