---
{"id": "kids-m4", "number": 4, "title": "Private information", "objective": "Keep private things private, and ask a grown-up before sharing."}
---
## Lesson: Private things stay safe
{"id": "kids-m4-l1", "minutes": 7, "objectives": ["Name things that are private", "Ask a grown-up before sharing them"], "evidence": ["unesco-ai-ethics"]}

*For the grown-up: everything in this lesson is pretend. The child never types a real name, address or password here.*

### Learn
Some things about you are **private**. Private means it's just for you and your family.

Private things are like treasure in a **locked box**: your home address, your passwords, and photos of you.

If a game, an app or a computer helper asks for something private, **stop and ask a grown-up first**.

### Example
```story
title: The game that asked too much
- [kid-a+laptop] Pip is playing a game on the tablet.
- [message+home] The game asks, "What is your home address?"
- [kid-a+stop] Pip stops. "That's private," Pip thinks.
- [family+ask] Pip asks Mum. Mum says, "Good thinking! A game doesn't need our address. Let's close it."
```

### Try it
```sort
prompt: These are pretend. Is it OK to share, or should you ask a grown-up first?
categories: share = [thumbs-up] OK to share | ask = [lock] Ask a grown-up first
- [cat] Your favourite animal -> share | Your favourite animal is fine to talk about.
- [home] Where you live -> ask | Your address is private. Ask a grown-up first.
- [apple] Your favourite fruit -> share | That's fine to share.
- ! [password] Your password -> ask | Passwords are private. Only share them with your parent or guardian.
- [photo] A photo of you -> ask | Photos of you are private. Ask a grown-up first.
- [music] Your favourite song -> share | That's fine to share.
```

### Check
```choice
prompt: A game asks for your home address. What do you do?
layout: pictures
* [stop] Stop, and ask a grown-up | Yes! Your address is private. A grown-up will help you decide.
- [laptop] Type it in | Your address is private. Stop and ask a grown-up first.
- [message] Tell the game a friend's address | A friend's address is private too.
```

### Remember
- Private things are like **treasure**: address, passwords, photos of you.
- **Stop and ask** a grown-up before sharing them.

## Lesson: Photos and asking first
{"id": "kids-m4-l2", "minutes": 7, "objectives": ["Ask before sharing a photo of yourself or someone else"], "evidence": ["unesco-ai-ethics"]}

### Learn
A photo shows what someone looks like, and sometimes where they are.

Before you share a photo of **someone else**, ask them: "Is it OK to share this?" And ask a grown-up too.

If someone says **no**, we don't share it.

### Example
```story
title: The silly photo
- [kid-c+camera] Ama takes a silly photo of Sam with ice cream on his nose.
- [nova+message] Ama says, "Nova, send this to the whole class!"
- [nova] Nova says, "Let's ask Sam and a grown-up first."
- [kid-b] Sam says, "No, please don't. I feel embarrassed."
- [kid-c+heart] Ama doesn't send it. "OK, Sam. It's your photo."
```

### Try it
```scenario
title: Pip's photo
view: plain

# n1
art: kid-a+camera
situation: Pip takes a photo of Ama at the park. Nova says, "Shall I share it with everyone?"
question: What should Pip do first?
- best | Ask Ama, and ask a grown-up | Yes! It's Ama's photo too, so Ama gets a say. | n2
- unsafe | Share it right away | Ama didn't say yes, and a grown-up didn't help decide. | n3
- unsafe | Share it only with a few people | Even a few people is sharing. Ask Ama and a grown-up first. | n3

# n2
end: good
art: kid-c+thumbs-up
outcome: Ama says, "Yes, but only with my grandma." Pip's dad helps send it just to Grandma.
debrief: Asking first means everyone feels safe and respected.

# n3
end: bad
art: kid-c
outcome: Ama sees her photo shared. She didn't want that, and she feels upset.
debrief: Always ask the person in the photo, and a grown-up, before sharing.
```

### Check
```choice
prompt: Before you share a photo of a friend, what should you do?
layout: pictures
* [ask] Ask your friend and a grown-up | Yes! Your friend gets to say yes or no.
- [camera] Take more photos | More photos don't help. Ask first.
- [message] Send it fast | Sending fast means nobody got asked. Ask first.
```

### Remember
- Ask **before** you share a photo.
- If someone says **no**, we don't share it.

## Practice: The treasure box
{"id": "kids-m4-p", "minutes": 4}

Help Pip decide what goes in the locked treasure box. Remember: this is pretend!

```sort
prompt: Locked box, or OK to share?
categories: lock = [lock] Locked box: ask a grown-up | share = [thumbs-up] OK to share
- [password] A password -> lock | Passwords always go in the locked box.
- [ball] "I like playing ball" -> share | Things you like to play are fine to share.
- [home] Where you live -> lock | Addresses go in the locked box.
- [camera] A photo of your family -> lock | Ask a grown-up before sharing family photos.
- [star] "My favourite colour is yellow" -> share | Favourite colours are fine to share.
```

```checklist
prompt: My privacy promises. Choose the promises you will keep, then say them with your grown-up.
* I ask a grown-up before sharing private things.
* I ask before I share a photo of someone.
* I never share my password, except with my parent or guardian.
* If someone says no, I don't share it.
```

*For the grown-up: when this game is finished, it's a good place for a break. The next module can wait for another day.*
