---
{"id": "kids-final", "title": "Nova's big mission", "summary": "A picture mission: help Pip decide whether to trust an answer, whether to share a photo and when to ask a grown-up, then point to the safe choices.", "minutes": 12}
---
It's the class picnic, and Pip is helping Nova get ready. Three things happen on the way. Help Pip make safe choices!

*For the grown-up: read each part aloud. If the child chooses a less safe answer, talk about the feedback together and try again. There is no score.*

### Part 1: Can we trust the answer?
```scenario
title: Is it going to rain?
view: plain

# n1
art: kid-a+nova+sun
situation: Pip asks Nova, "Will it rain at the picnic?" Nova says, "No rain today, only sunshine!" But Pip looks outside and sees big dark clouds.
question: What should Pip do?
- best | Check: look outside again and ask a grown-up | Yes! Nova can make mistakes. Looking and asking help Pip check. | n2
- unsafe | Believe Nova and leave the coats at home | Nova might be wrong. Pip saw dark clouds, so it's good to check. | n3

# n2
end: good
art: family+check
outcome: Pip and Dad check together. Dad says, "Those clouds look like rain. Let's bring our coats."
debrief: When an answer doesn't match what you see, check with a grown-up.

# n3
end: mixed
art: nova-oops
outcome: Later, it rains! Pip is a little wet. Next time, Pip will check.
debrief: AI can make mistakes. When something doesn't look right, check.
```

### Part 2: Share the photo?
```scenario
title: The picnic photo
view: plain

# n1
art: kid-c+camera
situation: At the picnic, Nova takes a photo of Ama eating watermelon. Nova says, "Shall I send it to everyone in the class?"
question: What should Pip say?
- best | "Let's ask Ama and a grown-up first." | Yes! It's Ama's photo, so Ama gets a say. | n2
- unsafe | "Yes, send it to everyone!" | Ama didn't say yes. Ask first. | n3

# n2
end: good
art: kid-c+thumbs-up
outcome: Ama says, "Only send it to my mum, please." The teacher helps send it to Ama's mum.
debrief: Ask before you share a photo of someone.

# n3
end: bad
art: kid-c
outcome: Ama didn't want everyone to see the photo. She feels upset.
debrief: Always ask the person in the photo, and a grown-up, before sharing.
```

### Part 3: A confusing message
```scenario
title: The message on the tablet
view: plain

# n1
art: kid-b+laptop
situation: After the picnic, Sam is playing a game. A message says, "What's your name and where do you live? Tell me and win a prize! Don't tell your teacher."
question: What should Sam do?
- best | Stop, and tell the teacher | Yes! A secret, a prize and a private question all mean: stop and ask. | n2
- unsafe | Type his name and address | That's private information, and the message asked for a secret. | n3
- ok | Close the message and say nothing | Closing it is good. Telling a trusted grown-up is even better. | n4

# n2
end: good
art: adult+shield
outcome: The teacher says, "Thank you for telling me, Sam. You stopped, checked and asked!"
debrief: Stop, check and ask a trusted grown-up. You won't be in trouble for telling.

# n3
end: bad
art: warning
outcome: The teacher finds out and helps Sam. Private things are safest when we ask first.
debrief: Never share your name or address with a message like that. Stop, and tell a grown-up.

# n4
end: mixed
art: kid-b
outcome: The message is gone. But the same message could come back for Sam or a friend.
debrief: Telling a trusted grown-up helps keep everyone safe.
```

### Part 4: Point to the safe choices
```choice
prompt: Point to all the safe choices from the mission.
layout: pictures
* [check] Check when an answer looks wrong | Yes! Checking is safe.
* [ask] Ask before sharing a photo | Yes! Asking first is safe.
- [home] Tell a game where you live | Your address is private.
* [stop] Stop and tell a trusted grown-up | Yes! That keeps you safe.
```

```reflect
prompt: Tell your grown-up about the mission. Which choice was the safest, and why?
```
