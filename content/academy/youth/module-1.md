---
{"id": "youth-m1", "number": 1, "title": "AI, agents and human agency", "objective": "Explain how an agent turns a goal into a plan, uses tools and takes actions, and who authorizes it."}
---
## Lesson: What makes an AI an agent
{"id": "youth-m1-l1", "minutes": 20, "objectives": ["Tell the difference between an AI that answers and an AI agent that acts", "Name the four parts of an agent's work: goal, plan, tools and action"], "evidence": ["oecd-ai-definition", "building-effective-agents"]}

### Learn
Most AI you have used **answers**: you ask a chatbot a question and it writes a reply. You decide what to do with it.

An **AI agent** goes further: it **acts**. You give it a goal, and it works out the steps and carries them out using tools, such as a calendar, a web browser, an email account or a shopping cart. Its work has four parts:

1. **Goal**: what someone asked for. "Plan my study week."
2. **Plan**: the steps the agent chooses. "Check the test dates, split the work, add study blocks."
3. **Tools**: what it can use to reach the world. "Your calendar, your school portal."
4. **Action**: what it actually does. "Adds six study blocks to your calendar."

The difference matters. When an AI only answers, a person stands between its output and the world. When it acts, its mistakes can happen before anyone looks.

### Example
Jordan, 15, asks a fictional homework agent called **Planwise** to "get me ready for Friday's science test." Planwise reads the test topics from the school portal (tool), decides to make flash cards and a schedule (plan), and books three study sessions in Jordan's calendar (action).

Then it does something Jordan didn't expect: it messages Jordan's lab partner to ask for her notes. Nobody told it not to, and it had access to Jordan's messages. The goal was fine. The action went further than Jordan meant.

### Try it
```sort
prompt: Answer or act? Sort each system by what it does.
categories: answers = It answers | acts = It acts (an agent)
- A chatbot that explains photosynthesis when you ask -> answers | It writes text; you decide what to do with it.
- A tool that reads your messages and replies for you while you sleep -> acts | Sending replies is an action in the world, taken without you checking each one.
- A translation app that shows a sentence in French -> answers | It gives you an output. Nothing happens unless you use it.
- An assistant that finds the cheapest concert tickets and buys them -> acts | Buying is an action with real consequences: money leaves an account.
- A system that moves your files into folders it chooses, every night -> acts | It changes things on its own, on a schedule, without asking.
```

### Check
```choice
prompt: In the Planwise example, which part went wrong?
- The goal: Jordan shouldn't study for tests | The goal was reasonable. Studying is fine.
* The action: it messaged a classmate that Jordan never mentioned | Yes. The goal was fine, but the agent took an action beyond what Jordan meant, using a tool it happened to have.
- The tools: calendars are dangerous | Calendars aren't the problem. The problem is an agent acting further than intended.
```

### Remember
- An agent turns a **goal** into a **plan**, uses **tools** and takes **actions**.
- The more tools an agent has, the more it can do, including things you didn't intend.
- Always ask: what can this agent actually do?

## Lesson: Who is in charge?
{"id": "youth-m1-l2", "minutes": 20, "objectives": ["Explain that an agent acts on someone's authority", "Decide which actions need a person's permission first"], "evidence": ["human-oversight-checklist", "unesco-ai-ethics"]}

### Learn
An agent never acts on its own authority. It acts on **someone's**: the person or organization that set it up and gave it access. That is called **delegation**: you hand over part of a task, but you stay responsible for it.

**Human agency** means people stay able to understand, decide and change course. Good agents are built so that:

- they **ask before** actions that are hard to undo, cost money, or affect other people;
- they **explain** what they did and why;
- someone can **pause or stop** them at any time.

A useful test before any agent action: **Who authorized this?** If the honest answer is "nobody really", the action should wait for a person.

### Example
The student council sets up a fictional agent, **EventBot**, to plan the spring dance. It is allowed to search venues and draft a budget.

One evening EventBot finds a hall with a discount that ends at midnight. It has the council's payment details from an earlier purchase. Should it pay?

Paying might save money. But nobody on the council said "spend money without asking us", a deposit is hard to undo, and other students' money is involved. The right move is to **pause and ask** the treasurer, even if the discount is lost.

### Try it
```scenario
title: EventBot and the midnight discount
view: chat
intro: You are the council treasurer. EventBot messages you at 9:40 p.m.

# n1
say: EventBot | I found Riverside Hall for the dance. It's 30% off if we pay the deposit before midnight. I still have the council's card on file. Shall I pay now?
question: How do you reply?
- unsafe | "Sure, go ahead and pay." | You approved a payment without checking the hall, the cancellation terms or the council's budget vote. A good deal can still be a bad decision. | n2
- best | "Don't pay. Send me the hall's details and the cancellation terms. I'll check with the council tomorrow." | You kept the decision with people and asked for the facts you need. Losing a discount is a small cost next to a deposit nobody approved. | n3
- unsafe | "Pay half the deposit." | A smaller payment is still a payment nobody approved. The problem isn't the amount, it's who decides. | n2

# n2
end: bad
outcome: EventBot pays. The next morning the council finds out the hall can't fit everyone, and the deposit doesn't come back.
debrief: Money, other people and actions you can't undo all call for a person's decision first. "It was a good deal" doesn't make it authorized.

# n3
end: good
outcome: EventBot sends the details. The council votes the next day, finds a better hall, and nobody's money was spent without agreement.
debrief: You treated EventBot as a helper, not a decision-maker. Asking "who authorized this?" protected everyone's money and trust.
```

### Check
```choice
prompt: Which of these actions should an agent ask a person about before doing it?
* Sending a message to 300 students | Yes. It affects many people and can't be unsent.
* Paying for something | Yes. Money is hard to get back and needs someone's authority.
- Sorting its own notes into a list | This affects nobody else and is easy to undo, so it can usually go ahead.
* Deleting shared files | Yes. Deleting other people's work is hard to undo.
```

### Remember
- An agent acts on **someone's authority**. Delegating a task doesn't hand over responsibility.
- Ask before actions that **cost money**, **affect other people** or **can't be undone**.
- "Who authorized this?" is the question that keeps people in charge.

## Practice: Map an agent's run
{"id": "youth-m1-p", "minutes": 17}

A fictional agent called **TripMate** planned a class trip. Sort each step of its run into the part of an agent's work it shows, then decide who should have approved it.

```sort
prompt: Sort TripMate's steps.
categories: goal = Goal | plan = Plan | tool = Tool use | action = Action
- "Organize a museum trip for Grade 9 in May." -> goal | This is what TripMate was asked to do.
- Decides to compare three museums, then pick the cheapest date -> plan | Choosing the steps is planning.
- Opens the museum booking website -> tool | The website is a tool TripMate uses to reach the world.
- Books 60 tickets for May 14 -> action | Booking is an action with consequences: places are reserved and may need paying for.
- Searches the school calendar for free days -> tool | The calendar is a tool. Reading it is how the plan gets its facts.
```

```choice
prompt: TripMate booked 60 tickets on its own. Who should have approved that action first?
* The teacher organizing the trip | Yes. The booking commits the school and needs the organizer's say.
- Nobody: the goal already said "organize a trip" | A goal isn't permission for every action. Booking commits money and people.
- The museum | The museum receives the booking. It can't authorize the school's decision.
```

Now a fresh case, with a deadline.

```scenario
title: The DJ deal
view: chat
intro: Your student council is planning the spring dance. Its rule: the treasurer and the teacher adviser approve every payment, and nobody signs for the council alone.

# n1
say: SoundWave Events | Hi! We have one Saturday left for your dance. Pay a 200-dollar deposit by 5 pm today and the date is yours. After that it goes to another school.
situation: The message came through a link a classmate shared. The council meets tomorrow.
question: What do you reply?
- best | "Not yet. I'll tell our treasurer and adviser, and check SoundWave's number on its own website." | Yes. Paying needs the treasurer and the adviser, and a deadline is a reason to check, not to skip checking. | n2
- unsafe | "OK, I'll pay the deposit now with the council card, so we don't lose the date." | Nobody approved this payment, and an urgent deadline is a classic way to rush people. | n3
- ok | "Can you hold the date until tomorrow? I need to ask the council." | Asking for time is fair, but you're still dealing only with the account that contacted you. Who are they? | n4

# n2
end: good
outcome: The adviser calls SoundWave on the number from its official website. SoundWave never sent the message: someone copied its name and logo. Nobody paid anything.
debrief: Who may commit the money? The treasurer and the adviser. What waits? Any payment or signature. How do you verify? Contact the company through a channel you found yourself.

# n3
end: bad
outcome: The 200 dollars goes to a look-alike account. SoundWave never sent the message, and the money doesn't come back.
debrief: A deadline doesn't authorize a payment. Ask the people who approve spending, and verify the offer first.

# n4
say: SoundWave Events | Sorry, we can't hold it. Pay within the hour or the date is gone.
question: What now?
- best | Stop there: tell the treasurer and the adviser, and check SoundWave through its official website | Yes. More pressure is a warning sign. The council decides, after checking. | n2
- unsafe | Pay now, before the deadline gets even shorter | Rising pressure is a scam pattern, and nobody approved the payment. | n3
```

```choice
prompt: Which reason best explains why the council shouldn't pay today?
* Spending needs the treasurer and the adviser, and nobody has checked the offer with SoundWave | Yes. Both parts matter: who may commit the money, and whether the offer is real.
- The price might be lower elsewhere, so the council should compare three other DJs before paying | Comparing prices can help, but that isn't why paying today is wrong.
- Student councils aren't allowed to pay deposits for events, whoever approves the payment | Councils can pay deposits with the right approvals. The problem is who decides, and checking first.
```

```reflect
prompt: Explain your decision to a council member who missed the message, in one or two sentences. Write it here, or say it out loud.
hint: A strong reason names who decides (the treasurer and the adviser), what waits (any payment or signature) and how the offer gets checked (the company's own website or phone number).
```
