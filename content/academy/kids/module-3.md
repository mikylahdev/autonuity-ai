---
{"id": "kids-m3", "number": 3, "title": "Fairness and kindness", "objective": "Choose a fair rule when two children are treated differently, and be kind."}
---
## Lesson: Is it fair?
{"id": "kids-m3-l1", "minutes": 7, "objectives": ["Notice when two children are treated differently for no good reason", "Choose a fairer rule"], "evidence": ["unesco-ai-ethics"]}

### Learn
**Fair** means everyone gets a fair chance.

A rule is fair when it treats people the same way for the same thing. If two children both help, they should both get a thank you.

Sometimes a computer helper follows a rule that is **not fair**. People can notice it and **change the rule**.

### Example
```story
title: Nova's sticker rule
- [school+nova] In Pip's class, Nova gives out stickers to children who help tidy up.
- [kid-a+star] Pip helps tidy up and gets a star sticker.
- [kid-b] Sam helps too, but Sam gets no sticker.
- [nova-oops] Why? Nova's rule was: "Only children sitting near the window get stickers." Sam sits by the door.
- [adult+scale] The teacher says, "That rule isn't fair. Everyone who helps should get a sticker."
```

### Try it
```choice
prompt: Pip and Sam both helped. Which rule is the fairest?
layout: pictures
* [star] Everyone who helps gets a sticker | Yes! That rule treats everyone who helps the same way.
- [door] Only children near the window get a sticker | Where you sit has nothing to do with helping. That's not fair.
- [kid-a] Only children called Pip get a sticker | Your name has nothing to do with helping. That's not fair.
```

### Check
```choice
prompt: Sam helped but got no sticker, because of where he sits. Is that fair?
layout: pictures
- [thumbs-up] Yes, it's fair | Sam helped too. Where he sits shouldn't matter.
* [scale] No, it's not fair | Right! Sam helped, so he should get a sticker too.
```

### Remember
- **Fair** means everyone who does the same thing gets the same chance.
- If a rule is not fair, tell a grown-up. People can **change the rule**.

## Lesson: Kind words
{"id": "kids-m3-l2", "minutes": 7, "objectives": ["Tell kind words from unkind words", "Know what to do when a game or helper is unkind"], "evidence": ["unesco-ai-ethics"]}

### Learn
**Kind** words help people feel good. Unkind words hurt.

Computer helpers should use kind words too. People choose how helpers talk.

If a game or a helper says something **unkind**, tell a grown-up, and be kind to the person who was hurt.

### Example
```story
title: Ama's drawing
- [kid-c+paint] Ama paints a picture of her dog.
- [laptop] A drawing game on the tablet says, "That's a bad drawing."
- [kid-c] Ama feels sad.
- [kid-a+heart] Pip says, "I like your dog! Let's paint another one together."
- [adult] Pip tells the teacher. The teacher says, "Thank you, Pip. We'll stop using that game."
```

### Try it
```sort
prompt: Kind, or unkind? Sort the words.
categories: kind = [heart] Kind | unkind = [warning] Unkind
- "Good try! Let's practise together." -> kind | Kind words help people keep trying.
- "Your drawing is bad." -> unkind | That hurts. We can say what we like instead.
- "Everyone can play." -> kind | Including everyone is kind and fair.
- "You can't play, you're too little." -> unkind | Leaving someone out hurts their feelings.
- "Thank you for helping!" -> kind | Saying thank you is kind.
```

### Check
```choice
prompt: A game says something unkind to your friend. What can you do?
layout: pictures
* [heart] Be kind to your friend, and tell a grown-up | Yes! That helps your friend, and the grown-up can do something about the game.
- [kid-b] Laugh at what the game said | Laughing could hurt your friend even more.
- [warning] Say something unkind back | Being unkind back doesn't help. Tell a grown-up instead.
```

### Remember
- We use **kind words**, and helpers should too.
- If a game or helper is unkind, **tell a grown-up**.

## Practice: Fair snack time
{"id": "kids-m3-p", "minutes": 4}

Nova is helping with snack time. There are six apples and three children: Pip, Sam and Ama.

```choice
prompt: Which way of sharing the apples is fair?
layout: pictures
* [apple] Each child gets two apples | Yes! Two, two and two: everyone gets the same.
- [kid-a] Pip gets all six apples | Then Sam and Ama get none. That's not fair.
- [kid-b] Whoever shouts loudest gets the most | Shouting isn't a fair rule. Everyone should get a fair share.
```

```reflect
prompt: Tell your grown-up about a time something felt fair, or not fair. What would make it fair?
```

*For the grown-up: when this game is finished, it's a good place for a break. The next module can wait for another day.*
