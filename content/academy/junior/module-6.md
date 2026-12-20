---
{"id": "junior-m6", "number": 6, "title": "Responsible digital citizenship", "objective": "Agree on fair, safe and honest ways to use AI with others."}
---
## Lesson: Our class AI agreement
{"id": "junior-m6-l1", "minutes": 12, "objectives": ["Explain what a class agreement is for", "Choose rules that make AI use fair, safe and honest"], "evidence": ["unesco-ai-ethics", "oecd-ai-principles"]}

### Learn
A **digital citizen** is someone who uses technology in ways that are safe, fair, honest and kind to others.

An **agreement** is a set of rules a group decides on **together**. Because everyone helped make it, everyone understands it and it's easier to follow.

A good class AI agreement covers:

- **Honesty**: we say when we used AI.
- **Checking**: we check AI answers before we rely on them.
- **Privacy**: we don't put our own or others' private information into AI tools.
- **Kindness**: we never use AI to make fun of or fake things about others.
- **People decide**: important choices stay with people.

### Example
Brightwater's Grade 5 class writes an agreement. Theo suggests "We can use AI for anything." The class discusses it: anything? Even making a fake picture of a classmate? They change it to "We can use AI for ideas and practice, and we say when we did."

Priya adds "We never put a classmate's photo or name into an AI tool without asking." Everyone signs it, and it goes on the wall.

### Try it
```sort
prompt: Should this go in the class AI agreement?
categories: in = Put it in | out = Leave it out
- We say when and how we used AI in our work. -> in | Honesty builds trust.
- We check important AI answers with a trusted source. -> in | AI can be wrong, so checking is part of using it well.
- We let AI make all our decisions. -> out | People make important decisions.
- We never make fake pictures or videos of real people. -> in | Fake media can hurt people, even as a joke.
- We share our passwords with AI tools so they work better. -> out | Passwords stay private.
- We don't put classmates' names or photos into AI tools without asking. -> in | That's their private information.
```

### Check
```choice
prompt: Why does a class make an agreement together, instead of the teacher just handing out rules?
* When everyone helps decide, everyone understands the rules and is more likely to follow them | Yes. Shared rules are owned by everyone.
- So nobody has to follow it | Everyone follows it, because everyone agreed.
- Because teachers aren't allowed to make rules | Teachers can make rules. Deciding together just works better for this kind of agreement.
```

### Remember
- A **digital citizen** is safe, fair, honest and kind online.
- A class **agreement** is decided **together** and followed by everyone.

## Lesson: Fake media and kindness
{"id": "junior-m6-l2", "minutes": 12, "objectives": ["Explain why fake pictures and videos of real people can hurt", "Choose a kind, responsible response"], "evidence": ["unesco-ai-ethics"]}

### Learn
AI can now make pictures, voices and videos that look and sound real. When they show **real people** doing or saying things they never did, they're called **deepfakes**.

Even as a "joke", a fake picture of a classmate can embarrass them, spread fast and be hard to take back.

If you see one:

1. **Don't share it**, not even to say "look how fake this is".
2. **Support** the person it's about.
3. **Tell** a trusted adult, like a teacher or parent.

### Example
Someone in Kofi's class makes an AI picture of Mei with a silly hairstyle and sends it around the group chat. Some people laugh. Mei is upset.

Kofi doesn't forward it. He messages Mei, "That's not cool, I'm sorry," and tells their teacher, who helps take it down and talks with the class about the agreement they signed.

### Try it
```scenario
title: The fake picture
view: chat

# n1
say: Group chat | lol look what I made of Theo with AI
situation: The picture shows Theo crying in the cafeteria. It never happened.
question: What do you do?
- unsafe | Forward it to another group, it's funny | Sharing spreads it further and makes it harder to take back. | n2
- best | Don't share it, check on Theo, and tell a teacher | Yes. That protects Theo and gets help to remove it. | n3
- ok | Reply "this is fake" in the group chat | Saying it's fake helps a bit, but the picture is still spreading. An adult can help stop it. | n4

# n2
end: bad
outcome: The picture reaches people Theo doesn't even know. He doesn't want to come to school.
debrief: Sharing hurtful fakes spreads the harm, even when it's meant as a joke.

# n3
end: good
outcome: Theo feels supported. The teacher helps remove the picture, and the class talks about the agreement.
debrief: Don't share, support the person and tell a trusted adult.

# n4
end: mixed
outcome: Some people stop sharing, but the picture keeps going around until a teacher hears about it a few days later.
debrief: Speaking up is good. Telling a trusted adult as well gets it stopped faster.
```

### Check
```choice
prompt: You see an AI-made fake picture of a classmate. What should you NOT do?
* Share it so others can see how fake it looks | Right, don't do this: sharing spreads it, whatever the reason.
- Check on your classmate | That's a kind thing to do.
- Tell a trusted adult | That's the right thing to do.
```

### Remember
- Fake pictures of real people can **hurt**. **Don't share** them.
- **Support** the person and **tell** a trusted adult.

## Practice: My AI promises
{"id": "junior-m6-p", "minutes": 8}

```sequence
prompt: You read a surprising AI answer you want to use in a project. Put the steps in a responsible order.
explain: Pause first, check with a trusted source, use it in your own words, and say how you used AI.
- Pause: does it sound right? | Stopping first gives you time to think.
- Check it against a trusted source | A source shows whether it's true.
- Use the checked facts in your own words | Your own words show your own thinking.
- Say in your project how you used AI | Honesty is part of responsible use.
```

```checklist
prompt: Choose the promises you'll keep as a digital citizen.
* I check AI answers before I rely on them.
* I keep my own and other people's private information private.
* I say when and how I used AI.
* I never make or share fake pictures of real people.
* I ask a trusted adult when something online feels wrong.
```
