---
{"id": "kids-m6", "number": 6, "title": "Using AI together", "objective": "Point to one helpful and one unsafe thing an AI helper could do, and use AI together with a grown-up."}
---
## Lesson: Helpful or not safe?
{"id": "kids-m6-l1", "minutes": 7, "objectives": ["Tell a helpful thing an AI helper could do from an unsafe one"], "evidence": ["unesco-ai-ethics", "what-is-ai"]}

### Learn
AI helpers can do **helpful** things: read a story aloud, find a song, or help us draw.

Some things are **not safe** for a helper to do on its own: buying things, sharing private things, or talking to people we don't know.

We use AI **together** with a grown-up.

### Example
```story
title: Bedtime story
- [kid-c+elder] Ama and Grandpa ask Nova for a bedtime story.
- [nova+book+moon] Nova reads a story about the moon. Ama loves it!
- [nova+money] Then Nova says, "Shall I buy the next book with Grandpa's card?"
- [elder+stop] Grandpa says, "No, Nova. Ask me first, and I'll decide."
- [kid-c+nova-happy] Reading was helpful. Buying needed Grandpa to decide.
```

### Try it
```sort
prompt: Helpful, or not safe for a helper to do on its own?
categories: helpful = [thumbs-up] Helpful | unsafe = [warning] Not safe on its own
- [book] Read a story aloud -> helpful | Reading a story is a helpful job.
- [paint] Help you draw a cat -> helpful | Helping with drawing is fun and helpful.
- ! [home] Tell someone where you live -> unsafe | Your address is private. That's not safe.
- [card] Buy something with a grown-up's card -> unsafe | Buying needs a grown-up to decide.
- [music] Find a song about the moon -> helpful | Finding a song is helpful.
```

### Check
```choice
prompt: Which one is a helpful thing for Nova to do?
layout: pictures
* [book] Read a story aloud | Yes! That's helpful.
- [money] Buy toys on its own | Buying needs a grown-up to decide.
- [message] Chat with someone you don't know | Talking to people we don't know is not safe.
```

### Remember
- AI helpers can be **helpful**.
- Some things need a **grown-up** to decide. We use AI **together**.

## Lesson: Our helper rules
{"id": "kids-m6-l2", "minutes": 7, "objectives": ["Help make simple rules for using AI helpers with a grown-up"], "evidence": ["unesco-ai-ethics"]}

### Learn
Families and classes can make **rules** for computer helpers. Rules help everyone stay safe and fair.

Good rules sound like this: "We use AI with a grown-up." "We keep private things private." "We stop, check and ask." "We are kind."

### Example
```story
title: The class poster
- [school+team] Pip's class makes a poster: "Our helper rules".
- [kid-a] Pip says, "We keep private things private!"
- [kid-b] Sam says, "We stop, check and ask!"
- [kid-c] Ama says, "We are kind, and we're fair to everyone!"
- [adult+list] The teacher puts the poster on the wall, where everyone can see it.
```

### Try it
```sort
prompt: Is it a good helper rule?
categories: good = [thumbs-up] A good rule | notgood = [warning] Not a good rule
- [family] We use AI with a grown-up. -> good | Yes! Grown-ups help us decide.
- [home] We tell any app where we live. -> notgood | Addresses are private. That's not a good rule.
- [heart] We are kind and fair. -> good | Yes! Kindness and fairness are for everyone.
- [nova] We believe everything AI says. -> notgood | AI can make mistakes, so we check.
- [stop] We stop, check and ask. -> good | Yes! That keeps us safe.
```

### Check
```choice
prompt: Which rule keeps you safe?
layout: pictures
* [stop] Stop, check and ask a grown-up | Yes! That rule keeps you safe.
- [hand] Tap every button that flashes | Flashing buttons can be tricks. Stop first.
- [password] Share your password with apps | Passwords stay private.
```

### Remember
- Our helper rules: **with a grown-up**, **private stays private**, **stop, check, ask**, **be kind**.

## Practice: Picture mission
{"id": "kids-m6-p", "minutes": 4}

Nova wants to help. Point to the pictures!

```choice
prompt: Point to one helpful thing Nova could do.
layout: pictures
* [music] Play a song for dancing | Yes! That's helpful.
- [card] Buy a toy with Mum's card | Buying needs a grown-up to decide.
- [photo] Send your photo to everyone | Photos are private. Ask first.
```

```choice
prompt: Now point to one thing that is not safe for Nova to do on its own.
layout: pictures
- [book] Read a story | Reading a story is helpful and safe.
* [home] Tell a stranger where you live | Yes! That's not safe. Your address is private.
- [paint] Help you draw | Drawing together is helpful and safe.
```

```reflect
prompt: Tell your grown-up: one helpful thing and one unsafe thing an AI helper could do.
```

*For the grown-up: when this game is finished, it's a good place for a break. The next module can wait for another day.*
