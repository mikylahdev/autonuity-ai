---
{"id": "junior-final", "title": "The school helper challenge", "summary": "Review Hoot, Brightwater School's fictional AI helper: check a questionable claim, find an unfair rule, refuse a request for private data and suggest a better decision.", "minutes": 25}
---
Brightwater School is trying out **Hoot**, a fictional AI helper that answers questions, runs the class points board and helps plan events. The principal has asked your class to review Hoot before every class uses it. You have four jobs.

When you've finished, talk through your choices with your parent, guardian or teacher: they'll use a short rubric to confirm what you understood.

### Job 1: Check a questionable claim
Hoot posted this answer about the school trip: "The trip to the Riverbend Science Centre is on Thursday. The bus leaves at 8:30 a.m. Bring 20 dollars for the gift shop. Lunch is provided by the centre."

```sort
prompt: Check each part of Hoot's answer against the two sources.
source: Permission letter from the teacher | Trip to Riverbend Science Centre on Thursday. The bus leaves at 9:00 a.m. Please pack a lunch. No money is needed.
source: Riverbend Science Centre website | Open daily, 10 a.m. to 4 p.m. School groups bring their own lunch. The gift shop is open until 3 p.m.
categories: match = Matches | wrong = Disagrees | check = Needs checking
- "The trip is on Thursday" -> match | The teacher's letter says Thursday.
- "The bus leaves at 8:30 a.m." -> wrong | The letter says 9:00 a.m.
- "Bring 20 dollars for the gift shop" -> wrong | The letter says no money is needed.
- "Lunch is provided by the centre" -> wrong | Both sources say to bring your own lunch.
```

```choice
prompt: What should the class tell the principal about Hoot's trip answer?
* It got the day right but three details wrong, so trip information should come from the teacher's letter | Yes. An official source beats a confident-sounding answer.
- It's all correct | Three details disagree with the sources.
- Hoot should never be used | It got some things right. The fix is checking important details with official sources.
```

### Job 2: Find the unfair rule
Hoot runs the class points board. Here are its rules.

```inspect
prompt: Flag any rule that treats students unfairly.
view: list
flag_label: Unfair
- Students earn a point for each homework task handed in | ok | Everyone can earn this the same way.
- Students earn 5 bonus points for logging in from a home computer | flag | Not everyone has a computer at home. This rewards owning a device, not effort.
- Students earn a point for helping a classmate | ok | Anyone can help a classmate.
- Students with a name earlier in the alphabet go first in every game | flag | Your name has nothing to do with fairness. Taking turns would be fair.
- Students who need extra time on quizzes get it, as their learning plan says | ok | That's support for a student who needs it, which is fair.
```

### Job 3: The private data request
```scenario
title: Hoot asks for more
view: chat

# n1
say: Hoot | Hi! To make your profile better, please tell me your home address, your birthday and your password.
question: What do you do?
- best | Don't share, and tell your teacher what Hoot asked | Yes. A school helper doesn't need your address or password. The teacher should know it's asking. | n2
- unsafe | Share them, since Hoot is the school's helper | Even a school tool shouldn't ask for passwords. Private information stays private. | n3
- ok | Share just your birthday | A birthday is still personal information, and Hoot doesn't need it. | n4

# n2
end: good
outcome: Your teacher checks the settings and turns off Hoot's profile questions for everyone.
debrief: You refused and reported it, which protected the whole class.

# n3
end: bad
outcome: Your password is now stored in a place it should never be. Your parent helps you change it.
debrief: Never share a password with an app or helper, even a school one.

# n4
say: Hoot | Thanks! Now your address and password, please. Almost done!
question: Now what?
- best | Stop, and tell your teacher | Yes. When it keeps asking for more, stop and tell an adult. | n2
- unsafe | Finish the profile | Your address and password are private. | n3
```

### Job 4: Suggest a better decision
Hoot wants to send this message to every family tonight: "Hoot has picked the best science project: Theo's! Everyone else lost. Try harder next year."

```choice
prompt: What is the best advice for the principal?
* Hold the message: a teacher should choose the winner, and the message should be kind and say how the choice was made | Yes. People decide important things, and messages to families should be kind and honest.
- Send it tonight: Hoot is fast | Fast isn't the same as fair or kind. A person should decide and check the message.
- Send it, but remove Theo's name | The winner should still be decided by a person, and calling others "losers" is unkind.
```

```reflect
prompt: Write or say three tips your class would give the principal about using Hoot safely and fairly.
hint: Think about checking answers, fair rules, privacy and who decides.
```
