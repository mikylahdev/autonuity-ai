---
{
  "id": "what-is-agentic-ai",
  "title": "What is agentic AI?",
  "summary": "AI that acts, not just answers. How AI agents work, how they differ from simpler workflows, and why they raise new questions about oversight and accountability.",
  "topic": "agentic-ai",
  "level": "beginner",
  "format": "guide",
  "evidence": "educational",
  "status": "draft",
  "order": 2,
  "author": "AUTONUITY",
  "tags": ["agents", "agentic AI", "autonomy", "tools", "oversight"],
  "related": ["human-oversight-checklist", "building-effective-agents", "visibility-into-ai-agents"],
  "ai_assistance": "Drafted with AI assistance under human direction. Descriptions of published work were checked against the sources listed below. Awaiting founder review before publication.",
  "sources": [
    {"title": "Building effective agents", "publisher": "Anthropic (Erik S. and Barry Zhang)", "date": "December 19, 2024", "url": "https://www.anthropic.com/engineering/building-effective-agents", "type": "industry", "verified": "2026-12-07"},
    {"title": "ReAct: Synergizing Reasoning and Acting in Language Models", "publisher": "Yao et al., arXiv:2210.03629 (ICLR camera-ready)", "date": "2022, revised 2023", "url": "https://arxiv.org/abs/2210.03629", "type": "paper", "verified": "2026-12-07"},
    {"title": "Practices for Governing Agentic AI Systems", "publisher": "OpenAI (Shavit, Agarwal, Brundage and others)", "date": "December 14, 2023", "url": "https://openai.com/index/practices-for-governing-agentic-ai-systems/", "type": "industry", "verified": "2026-12-07"},
    {"title": "Visibility into AI Agents", "publisher": "Chan et al., arXiv:2401.13138 (ACM FAccT 2024)", "date": "2024", "url": "https://arxiv.org/abs/2401.13138", "type": "paper", "verified": "2026-12-07"},
    {"title": "Updates to the OECD's definition of an AI system explained", "publisher": "OECD.AI", "date": "November 29, 2023", "url": "https://oecd.ai/en/wonk/ai-system-definition-update", "type": "principles", "verified": "2026-12-07"}
  ]
}
---
For most of its history, AI has answered questions: is this email spam, what is in this photo, what should come next in this sentence. **Agentic AI** is different. An AI agent is given a goal and works towards it by taking actions, such as searching the web, writing and running code, filling in forms, sending messages or coordinating with other systems, while deciding for itself which step to take next.

That shift, from answering to acting, is why agents are so promising, and why they raise new questions about oversight.

## What makes a system agentic

Most AI agents today are built around a large language model, combined with a few other pieces:

- **A goal.** A task to accomplish, such as "find three suppliers and draft a comparison".
- **Tools.** Functions the model can call to get information or change something: search, a calendar, a database, email, a code interpreter.
- **Context and memory.** The instructions, documents, previous steps and results the agent can draw on.
- **A loop.** The agent decides on a step, takes it, looks at the result and decides what to do next, repeating until it finishes or gives up.

That loop is the heart of it. An influential 2022 paper, *ReAct*, showed that language models perform better on many tasks when they interleave reasoning about what to do with actions that gather new information, a pattern behind many of today's agents.[^2]

## Workflows and agents

Not every system that uses AI and tools is an agent. Anthropic's engineering guide draws a helpful distinction:[^1]

- In a **workflow**, models and tools follow steps that developers have defined in advance.
- In an **agent**, the model directs its own process and decides how to use its tools as it goes.

The same guide recommends starting with the simplest approach that works and adding autonomy only when it is needed.[^1] That is good engineering advice, and good oversight advice too: every decision you hand to the system is one you have to be able to supervise.

## A spectrum of autonomy

Autonomy is not on or off. The OECD's definition of an AI system notes that systems vary in their levels of autonomy.[^5] For agents, a practical way to think about it is:

| Level | Who decides | An example |
|---|---|---|
| Suggests | The agent proposes; a person acts | Drafts a reply for you to send |
| Acts with approval | The agent acts after a person approves each step | Prepares a purchase, waits for your yes |
| Acts within limits | The agent acts alone; a person monitors | Reschedules meetings within rules you set |
| Acts independently | The agent acts with little or no monitoring | Rare today, and the hardest to justify |

Moving up this scale can save time, but it changes the oversight you need.

## Why agents raise new questions

Agents inherit every limitation of the models inside them, and add some of their own:

- **Speed and scale.** An agent can take more actions in a minute than a person can review in an hour.
- **Compounding errors.** A small mistake early in a long task can lead to a chain of wrong actions.
- **Acting on false beliefs.** A model that states something untrue is a problem; an agent that *acts* on something untrue can do real harm.
- **Manipulation.** Text an agent reads, such as a web page or an email, can contain hidden instructions that try to redirect it. This is called [prompt injection](/resources/glossary/#term-prompt-injection).
- **Blurred accountability.** When an agent acts on someone's behalf, it is not always clear who is responsible for the outcome, especially when several agents and people are involved.

> [!WARNING] The core challenge
> The more an agent can do without asking, the less any person can check. Responsible agentic AI is largely about deciding, deliberately, where those checks go.

## What responsible agentic AI looks like

Researchers and developers have started to describe what good governance of agents involves. OpenAI's white paper on governing agentic systems proposes practices such as limiting the actions an agent can take, requiring human approval for some of them, making its activity legible to the people responsible for it, and making sure it can be interrupted.[^3] Researchers studying accountability have proposed ways to make agents' use visible to those responsible for them: identifiers for agents, real-time monitoring and activity logs.[^4]

In practice, that adds up to a few habits:

- give agents only the access they need;
- require a person's approval before anything costly, external or irreversible;
- record what agents do, so it can be reviewed and explained;
- make sure a person can always pause or stop them.

Our [human oversight checklist for AI agents](/resources/human-oversight-checklist/) turns these habits into questions you can work through.

## Key terms

- [AI agent](/resources/glossary/#term-agent) and [agentic AI](/resources/glossary/#term-agentic-ai)
- [Tool use](/resources/glossary/#term-tool-use)
- [Workflow](/resources/glossary/#term-workflow)
- [Human-in-the-loop](/resources/glossary/#term-human-in-the-loop) and [human-on-the-loop](/resources/glossary/#term-human-on-the-loop)
