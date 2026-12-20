---
{"id": "kids-m2", "number": 2, "title": "What AI can and cannot do", "objective": "Know that AI can make mistakes, and choose a way to check."}
---
## Lesson: Nova makes a mistake
{"id": "kids-m2-l1", "minutes": 6, "objectives": ["Know that AI can make mistakes, even when it sounds sure"], "evidence": ["what-is-ai"]}

### Learn
AI helpers like Nova can answer questions. They can be very helpful.

But AI can also **make mistakes**. Sometimes it says something wrong, and it still sounds very sure.

So when an answer sounds funny, we **check**.

### Example
```story
title: What does a cat say?
- [kid-a+nova] Pip asks, "Nova, what does a cat say?"
- [nova+cat] Nova says, "A cat says woof!"
- [kid-a] Pip laughs. "No, Nova! A cat says meow. A dog says woof!"
- [nova-oops] "Oops," says Nova. "I made a mistake. Thank you for checking, Pip."
```

### Try it
```scenario
title: Is the moon made of cheese?
view: plain

# n1
art: nova+moon
situation: Sam asks Nova about the moon. Nova says, "The moon is made of cheese!"
question: What should Sam do?
- best | Ask a grown-up, or look in a book about the moon | Great idea! A grown-up or a book can help Sam check. | n2
- unsafe | Believe Nova, because Nova is a computer | Computers can make mistakes too. It's good to check. | n3
- ok | Ask Nova again, louder | Asking the same helper again may give the same mistake. A grown-up or a book is a better way to check. | n3

# n2
end: good
art: book+moon
outcome: Sam and Mum look in a picture book. The moon is made of rock, not cheese!
debrief: When AI says something that sounds funny, check with a grown-up or a book.

# n3
end: mixed
art: nova-oops
outcome: Sam isn't sure. Then Mum says, "Let's look in a book together." The moon is made of rock!
debrief: Next time, check first with a grown-up or a book.
```

### Check
```choice
prompt: Can AI make mistakes?
layout: pictures
* [nova-oops] Yes, sometimes | Yes! AI can make mistakes, so we check.
- [nova-happy] No, never | AI can make mistakes, even when it sounds sure.
```

### Remember
- AI can be helpful, and AI can **make mistakes**.
- When an answer sounds funny, **check**.

## Lesson: Ways to check
{"id": "kids-m2-l2", "minutes": 7, "objectives": ["Name good ways to check an answer: ask a grown-up, look in a book, look for yourself"], "evidence": ["what-is-ai"]}

### Learn
There are good ways to check an answer:

1. **Ask** a grown-up you trust.
2. **Look** in a book.
3. **See** for yourself, when it is safe.

### Example
```story
title: How many legs?
- [kid-b+nova] Sam asks Nova, "How many legs does a spider have?"
- [nova] Nova says, "Six legs."
- [family+book] Sam and Dad find a picture of a spider in a book. They count together: one, two, three, four, five, six, seven, eight!
- [kid-b+star] "Eight legs!" says Sam. "We checked, and Nova was wrong."
```

### Try it
```sequence
prompt: Put Sam's checking steps in order.
explain: First the answer, then stop and think, then check, and then we know.
- Nova gives an answer
- Sam stops and thinks: "Does that sound right?"
- Sam and Dad look in a book together
- Now they know the right answer
```

### Check
```choice
prompt: Which are good ways to check an answer? Choose all the good ones.
layout: pictures
* [adult] Ask a grown-up | Yes! A grown-up can help you check.
* [book] Look in a book | Yes! Books are a good way to check.
- [nova] Just believe it | It's better to check. AI can make mistakes.
```

### Remember
- To check, **ask** a grown-up, **look** in a book, or **see** for yourself.

## Practice: Nova's quiz show
{"id": "kids-m2-p", "minutes": 4}

Nova is playing a quiz game. Some answers are right, and some are mistakes. Can you tell?

```sort
prompt: Nova said it. Is it right, or a mistake?
categories: right = [thumbs-up] Right | oops = [nova-oops] A mistake
- [dog] "Dogs can fly." -> oops | That's a mistake! Dogs run and walk, but they can't fly.
- [sun] "The sun comes up in the morning." -> right | That's right!
- [apple] "Apples grow on trees." -> right | That's right!
- [cat] "Cats say woof." -> oops | That's a mistake! Cats say meow.
```

```choice
prompt: When you are not sure if an answer is right, what can you do?
layout: pictures
* [ask] Ask a grown-up | Yes! A grown-up can help you check.
- [nova] Ask Nova to say it louder | A louder answer is not a better answer. Check with a grown-up.
```

*For the grown-up: when this game is finished, it's a good place for a break. The next module can wait for another day.*
