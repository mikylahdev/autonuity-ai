---
{"id": "kids-m5", "number": 5, "title": "Stop, check, ask", "objective": "Stop, check and ask a trusted grown-up when something feels confusing."}
---
## Lesson: Stop when it feels confusing
{"id": "kids-m5-l1", "minutes": 7, "objectives": ["Stop when a screen asks something confusing or pushes you to hurry", "Remember the three steps: stop, check, ask"], "evidence": ["unesco-ai-ethics"]}

### Learn
Sometimes a screen asks you to do something **confusing**, or to **hurry**: "Tap now!", "Quick, you won a prize!"

It's always OK to **stop**. Take your hands off the screen.

Then remember three steps: **Stop. Check. Ask.**

1. **Stop**: hands off the screen.
2. **Check**: does this feel OK, or confusing?
3. **Ask**: get a grown-up you trust.

### Example
```story
title: The prize that wasn't
- [kid-b+laptop] Sam is playing a game.
- [gift+warning] A message pops up: "You won a prize! Tap here, quick!"
- [kid-b+stop] Sam stops. Hands off the screen.
- [check] Sam checks: "That feels confusing. I didn't enter a contest."
- [adult+ask] Sam asks his big sister. She says, "Good stopping! That's a trick to make you tap. Let's close it."
```

### Try it
```sequence
prompt: Put the three steps in order.
explain: Stop first, so nothing happens by accident. Then check how it feels. Then ask a grown-up you trust.
- Stop: hands off the screen
- Check: does this feel OK, or confusing?
- Ask: get a grown-up you trust
```

### Check
```choice
prompt: A message says, "Tap now for a prize!" What do you do first?
layout: pictures
* [stop] Stop | Yes! Stop first. Then check and ask a grown-up.
- [hand] Tap it quickly | Tapping fast is what tricks want. Stop first.
```

### Remember
Sing it with your grown-up!

```song
title: Stop, check, ask
tempo: 104
- When a screen says hurry, I stop, stop, stop! | E4 E4 G4 G4 E4 D4 C4 G4 G4 G4:2
- I look and I think, and I check, check, check. | F4 F4 A4 A4 F4 E4 D4 A4 A4 A4:2
- If I'm still not sure, I ask, ask, ask: | G4 G4 C5 C5 B4 A4 G4 G4 G4:2
- My grown-up and I will work it out! | E4 G4 G4 A4 G4 E4 D4 D4 C4:2
```

## Lesson: My trusted grown-ups
{"id": "kids-m5-l2", "minutes": 7, "objectives": ["Name trusted grown-ups", "Know that a secret from your family is a reason to ask"], "evidence": ["unesco-ai-ethics"]}

### Learn
A **trusted grown-up** is someone who looks after you: a parent, a family member, a teacher or a caregiver.

On a screen, you can't always tell who someone really is. A picture can be pretend.

If someone online says, "**Keep this a secret** from your family", that is a sign to **tell a trusted grown-up**. You won't be in trouble for telling.

### Example
```story
title: The secret message
- [kid-a+laptop] Pip is playing a game with chat.
- [message] Someone in the game writes, "I'm a kid too. Don't tell your mum about our chats."
- [kid-a+stop] Pip stops. "A secret from my family? That doesn't feel right."
- [family+ask] Pip tells Dad. Dad says, "Thank you for telling me. You did the right thing."
- [shield] Dad turns off chat in the game.
```

### Try it
```sort
prompt: Is this a trusted grown-up you can ask for help?
categories: yes = [thumbs-up] Yes, a trusted grown-up | no = [warning] No, not someone to ask
- [adult] Your teacher -> yes | Teachers look after children at school.
- [elder] Grandma or Grandpa -> yes | Family members who look after you are trusted grown-ups.
- [message] Someone in a game you've never met -> no | You can't tell who they really are. Ask a trusted grown-up instead.
- [family] Your mum, dad or the person who looks after you -> yes | They are trusted grown-ups.
- ! [phone] A message that says "Don't tell anyone" -> no | Secrets from your family are a reason to tell a trusted grown-up.
```

### Check
```choice
prompt: Someone online says, "Keep our chat a secret from your family." What do you do?
layout: pictures
* [ask] Tell a trusted grown-up | Yes! You won't be in trouble. Telling keeps you safe.
- [lock] Keep the secret | A secret like that is a reason to tell a trusted grown-up.
- [message] Keep chatting | Stop, and tell a trusted grown-up.
```

### Remember
- **Trusted grown-ups** look after you.
- If someone online asks for a secret from your family, **tell** a trusted grown-up.

## Practice: Stop, check, ask story
{"id": "kids-m5-p", "minutes": 4}

```scenario
title: Ama and the shiny gems
view: plain

# n1
art: kid-c+laptop
situation: Ama is playing a game on Grandpa's tablet. A big button flashes: "Get 100 shiny gems now!"
question: What should Ama do?
- best | Stop, and ask Grandpa | Yes! Buttons like that can spend real money. | n2
- unsafe | Tap the button | That button could spend real money without anyone saying yes. | n3

# n2
art: elder+kid-c
situation: Grandpa looks. "This button costs real money," he says. "Thank you for asking."
question: What do they do?
- best | Close the button and keep playing | Yes! The game still works without the gems. | n4
- ok | Ask Mum later if they can buy some | Asking first is good. It's a grown-up's decision. | n4

# n3
end: bad
art: money+warning
outcome: Grandpa gets a message: some money was spent on gems. Nobody meant to buy them.
debrief: Stop, check and ask before tapping buttons that flash or hurry you.

# n4
end: good
art: kid-c+star
outcome: Ama keeps playing, and no money was spent.
debrief: Ama stopped, checked and asked. That's how to stay safe.
```

*For the grown-up: when this game is finished, it's a good place for a break. The next module can wait for another day.*
