---
{
  "id": "what-is-ai",
  "title": "What is artificial intelligence?",
  "summary": "A plain-language introduction to AI: what it is, how modern systems learn, what they can and cannot do, and why it matters to everyone.",
  "topic": "ai-basics",
  "level": "beginner",
  "format": "guide",
  "evidence": "educational",
  "status": "draft",
  "order": 1,
  "author": "AUTONUITY",
  "tags": ["AI", "machine learning", "basics", "definition", "large language models"],
  "related": ["what-is-agentic-ai", "glossary-link", "stanford-ai-index"],
  "ai_assistance": "Drafted with AI assistance under human direction. The definition and facts were checked against the sources listed below. Awaiting founder review before publication.",
  "sources": [
    {"title": "Updates to the OECD's definition of an AI system explained", "publisher": "OECD.AI (Russell, Grobelnik and Perset)", "date": "November 29, 2023", "url": "https://oecd.ai/en/wonk/ai-system-definition-update", "type": "principles", "verified": "2026-12-07"},
    {"title": "AI Risk Management Framework", "publisher": "NIST", "date": "January 26, 2023", "url": "https://www.nist.gov/itl/ai-risk-management-framework", "type": "guidance", "verified": "2026-12-07"},
    {"title": "AI Index", "publisher": "Stanford Institute for Human-Centered AI", "date": "2026 report", "url": "https://hai.stanford.edu/ai-index", "type": "report", "verified": "2026-12-07"}
  ]
}
---
Artificial intelligence is no longer a research curiosity. It filters your email, suggests what to watch, translates conversations and, increasingly, drafts documents and writes software. Yet the term is used so loosely that it can mean almost anything. This guide gives you a clear working definition, explains how today's systems learn, and sets out what they can and cannot do.

## A working definition

There is no single official definition of AI, but one of the most widely used comes from the OECD, which updated its wording in 2023. In plain language, it describes an AI system as a **machine-based system that, for a given objective, works out from the input it receives how to produce outputs** such as predictions, content, recommendations or decisions, which can influence physical or virtual environments.[^1]

Three ideas in that definition are worth holding on to:

- **Inference, not just rules.** An AI system works out how to respond from what it receives, rather than only following steps a programmer wrote out in advance. A calculator follows rules; a spam filter that learned what spam looks like infers.
- **Outputs that affect the world.** A recommendation changes what you watch; a decision about a loan changes someone's life. AI matters because its outputs are used.
- **Different degrees of independence.** The OECD notes that systems vary in how autonomous and adaptive they are.[^1] Some only suggest; others act. That spectrum is where [agentic AI](/resources/what-is-agentic-ai/) begins.

## How modern AI learns

Most AI today is built with **machine learning**: instead of writing every rule by hand, developers show a system many examples and let it learn the patterns. A system trained on thousands of labelled photos learns to recognize objects; one trained on past transactions learns what fraud tends to look like.

Two phases are worth distinguishing:

1. **Training**, when the system learns from data. This is slow, expensive and done before the system is used.
2. **Inference**, when the trained system is given new input and produces an output. This is what happens every time you use an AI tool.

Much of modern AI uses **deep learning**, which relies on large neural networks with many layers. **Large language models** (LLMs), the technology behind chat assistants, are deep-learning systems trained on very large collections of text to predict what comes next. That simple objective, at enormous scale, produces systems that can summarize, translate, write code and hold a conversation.

> [!NOTE] Learning from data cuts both ways
> A system learns whatever patterns its training data contains, including gaps and biases. That is why the quality and origin of training data matter so much.

## Different kinds of AI

| Kind | What it does | An everyday example |
|---|---|---|
| Predictive | Estimates a likely outcome | Fraud alerts, demand forecasts |
| Recommender | Ranks options for you | Streaming and shopping suggestions |
| Generative | Creates new content | Chat assistants, image generators |
| Agentic | Pursues a goal by taking actions | An assistant that books travel within limits you set |

These categories overlap, and many products combine several of them.

## What AI can and cannot do

AI systems are remarkably good at finding patterns in large amounts of data, producing fluent text, recognizing images and speech, and handling tasks that would take people far longer.

They also have real limits:

- **They can be confidently wrong.** Language models sometimes produce statements that sound plausible but are false, such as invented citations. This is often called *hallucination*.
- **They do not know when they are out of their depth.** A system may perform well on familiar cases and poorly on unusual ones, without signalling the difference.
- **They reflect their data.** Gaps and biases in training data can lead to unfair or unreliable results for some people.
- **They cannot be held responsible.** Accountability for what an AI system does always rests with the people and organizations that build and use it.

## Why it matters

Because AI outputs are used to make decisions, in hiring, lending, healthcare, education and the information we see, the way AI is designed, tested and governed affects everyone. That is why governments and standards bodies publish guidance such as the NIST AI Risk Management Framework, which helps organizations identify and manage the risks of AI systems.[^2]

The field also changes quickly. If you want to follow the evidence rather than the headlines, the Stanford AI Index publishes an annual, data-driven report on the state of AI.[^3]

## Key terms

You will meet these terms often. Each links to a plain-language definition in our [glossary](/resources/glossary/):

- [Machine learning](/resources/glossary/#term-machine-learning) and [training data](/resources/glossary/#term-training-data)
- [Inference](/resources/glossary/#term-inference)
- [Large language model](/resources/glossary/#term-llm)
- [Hallucination](/resources/glossary/#term-hallucination)

## Where to go next

Now that you know what AI is, the next step is understanding what changes when AI starts to act on its own: [What is agentic AI?](/resources/what-is-agentic-ai/)
