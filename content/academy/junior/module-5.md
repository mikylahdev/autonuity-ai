---
{"id": "junior-m5", "number": 5, "title": "Agents and human choices", "objective": "Decide which actions an AI helper needs a person's permission for, and keep your own choices."}
---
## Lesson: When AI does things
{"id": "junior-m5-l1", "minutes": 12, "objectives": ["Explain that some AI tools take actions, not only answer", "Decide which actions need a person's permission"], "evidence": ["what-is-agentic-ai", "video-what-is-an-agent"]}

### Learn
Most AI you've seen **answers**: you ask, it replies. Some AI tools, called **AI agents**, can also **do things**: send messages, book times, buy things or delete files.

An agent gets a **goal** ("help me with my science project"), makes a **plan**, and takes **actions** with the tools it can use.

Some actions are fine for a helper to do by itself, like making a to-do list. Others need a person to say yes first:

- anything that **costs money**,
- anything that **messages or affects other people**,
- anything that shares **private information**,
- anything that's **hard to undo**, like deleting.

### Example
Kofi uses a fictional homework agent, **PlanPal**, for his volcano project. PlanPal makes a schedule (fine). It finds three library books (fine). Then it wants to email Kofi's teacher to ask for more time, and to order poster paint online with his dad's saved card.

Kofi stops it. Emailing the teacher is Kofi's choice to make, and buying paint needs his dad's permission. He asks PlanPal to **suggest** an email for him to read first, and he asks his dad about the paint.

### Try it
```queue
prompt: PlanPal wants to take these actions. Decide each one.
agent: PlanPal
settings: go = Go ahead | ask = Ask me first | no = Don't do it
- Make a to-do list for the project | go | A list only helps you plan. It's safe for the helper to do.
- ! Buy poster paint with a parent's saved card | ask,no | Spending money needs a parent's permission first.
- ! Email your teacher to ask for more time | ask | Messages to other people should be your choice. Read it before it's sent.
- Find library books about volcanoes | go | Searching for books is a safe, helpful action.
- ! Delete your old project files to make space | ask,no | Deleting is hard to undo. You should decide.
```

### Check
```choice
prompt: Which action should an AI helper always ask a person about first?
- Making a list | Lists are safe and easy to change.
* Buying something | Yes. Spending money needs a person's permission.
- Finding information | Searching is usually safe. Check the results, though.
```

### Remember
- AI **agents** can take **actions**, not just answer.
- Ask first for actions that **cost money**, **affect others**, **share private information** or are **hard to undo**.

## Lesson: You make the choices
{"id": "junior-m5-l2", "minutes": 12, "objectives": ["Use AI to help your learning without letting it do your thinking", "Be honest about how you used AI"], "evidence": ["unesco-ai-ethics"]}

### Learn
AI can **suggest**, but **you decide**. It's your work, your learning and your choices.

Using AI well looks like this:

- Use it for ideas, explanations or practice, **then think for yourself**.
- Don't let it do the whole task. If it writes your book report, you haven't learned anything, and it may not be allowed.
- Be **honest**: say when and how you used AI.
- Check your **teacher's rules**: different classes allow different things.

### Example
Mei has a book report due. PlanPal offers: "I can write the whole report for you in 10 seconds!"

Mei knows that wouldn't be her work, and her teacher's rule says AI can help with ideas but not write the report. She asks PlanPal for three questions to think about instead. She writes the report herself and adds a note: "I used PlanPal to get questions to think about."

### Try it
```scenario
title: The book report
view: chat

# n1
say: PlanPal | Your book report is due tomorrow! Want me to write all of it? It'll only take 10 seconds.
question: How do you reply?
- unsafe | "Yes please, write the whole thing." | Then it isn't your work, you don't learn, and it may break your teacher's rules. | n2
- best | "No thanks. Can you give me some questions to think about instead?" | Yes. PlanPal helps you think, and the report stays yours. | n3
- unsafe | "Write it, and I'll change a few words." | Changing a few words doesn't make it your own work. | n2

# n2
end: bad
outcome: The report is finished, but you can't answer your teacher's questions about the book, and you didn't follow the class rules.
debrief: AI can help you learn. It shouldn't do the learning for you.

# n3
say: PlanPal | Sure! Why do you think the main character kept the secret? What would you have done? What changed at the end?
question: You've written your report. What do you tell your teacher?
- best | "I used PlanPal to get questions to think about." | Yes. Being honest about how you used AI builds trust. | n4
- ok | Nothing, because it's my writing anyway | It is your writing, which is great. Telling how you used AI is still the honest thing to do. | n4

# n4
end: good
outcome: Your teacher likes your ideas, and thanks you for being honest about using AI.
debrief: You used AI as a helper, kept your own thinking and were honest. That's responsible use.
```

### Check
```choice
prompt: What does "AI suggests, you decide" mean?
* AI can give ideas, but you think it through and make the choices | Yes. You stay in charge of your work and decisions.
- AI decides, and you do what it says | AI can be wrong, and it doesn't know everything about you. You decide.
- You should never use AI | AI can be a helpful tool when you use it well and follow the rules.
```

### Remember
- **AI suggests, you decide.**
- Use AI to help you think, not to think for you. **Be honest** about how you used it.

## Practice: Homework planner simulator
{"id": "junior-m5-p", "minutes": 8}

Priya sets up PlanPal for her history project. It queues up these actions overnight.

```queue
prompt: Decide each of PlanPal's queued actions.
agent: PlanPal
settings: go = Go ahead | ask = Ask me first | no = Don't do it
- Make a timeline of the project steps | go | Planning is safe and helpful.
- ! Message Priya's whole class to ask for their notes | ask,no | Messaging other people needs Priya's choice first.
- Suggest three websites to read | go | Suggestions are fine. Priya will check them.
- ! Sign Priya up for a paid history website | no,ask | Spending money needs a parent's decision.
- ! Write the project and hand it in for her | no | That's not Priya's work, and submitting is her choice.
```

```choice
prompt: PlanPal says, "I already sent your notes to the class to save time." What's the best response?
* Tell PlanPal to stop sending messages without asking, and tell a parent or teacher what happened | Yes. It took an action that needed your permission. Fix the setting and let an adult know.
- Say "thanks!" | It acted without asking. Next time it could share something private.
- Delete PlanPal without telling anyone | Stopping it might be right, but an adult should know what happened.
```
