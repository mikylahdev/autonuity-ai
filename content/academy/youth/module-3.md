---
{"id": "youth-m3", "number": 3, "title": "Deepfakes and misinformation", "objective": "Check synthetic media and viral claims by tracing their source before sharing."}
---
## Lesson: Why your eyes aren't enough
{"id": "youth-m3-l1", "minutes": 25, "objectives": ["Explain what synthetic media is and why visual clues are unreliable", "Tell strong evidence from weak clues"], "evidence": ["intl-ai-safety-report"]}

### Learn
**Synthetic media** is content made or changed by AI: images, video, voices and text. Some of it is harmless fun. Some is made to deceive, like a fake video of a real person saying something they never said. That is often called a **deepfake**.

You may have heard tips like "look for strange hands" or "watch for blinking." Those clues used to help, but generators keep improving, so **a fake can look perfect and a real photo can look odd**. Clues in the picture are weak evidence.

Strong evidence comes from **outside** the content:

- **Who posted it first**, and are they a real, accountable source?
- **Do trusted sources confirm it?** A real announcement shows up on official channels.
- **Provenance**: some tools attach information about where content came from and how it was edited. It helps when it's there, but it can be missing or stripped.

Keep two questions apart. **Is it confirmed?** If no accountable source confirms a claim or an offer, it is **unconfirmed**: don't act on it or pass it on. **Is it proven fake?** That needs positive evidence, such as the official account saying it's false, or fact-checkers showing how it was made. Official channels don't always update at the same moment, so a post missing from one channel means "not confirmed there yet", not "fake".

The safest habit is simple: **pause, check the source, then decide**. Never forward something just because it feels urgent.

### Example
A clip spreads in a group chat: a famous singer "announces" she'll give free concert tickets to anyone who enters their phone number on a website. The video looks real and the voice sounds right.

Leila doesn't check the singer's face for glitches. She checks the singer's official accounts: no such announcement, so the offer is unconfirmed at best. Then she looks up the website: it was registered two days earlier. It's a scam to collect phone numbers, made with a voice clone.

### Try it
```sort
prompt: How much does each clue tell you? Sort them.
categories: strong = Strong evidence | weak = Weak clue
- The video looks a bit blurry -> weak | Real videos are often blurry, and good fakes can be sharp. Blur proves nothing.
- The singer's official account says nothing about it -> strong | Strong evidence that the offer is unconfirmed, so don't act on it. On its own it doesn't prove the clip is fake: some announcements reach one channel before another.
- The clip has thousands of shares -> weak | Popular doesn't mean true. False content often spreads faster than corrections.
- Two news outlets with editorial standards report the clip is fake -> strong | Independent, accountable sources that check facts are strong evidence.
- The website asking for your number was created two days ago -> strong | Brand-new sites linked to urgent offers are a classic scam pattern.
- The voice sounds slightly robotic -> weak | Voice clones can sound natural, and real recordings can sound odd. A weak clue either way.
```

```choice
prompt: The school website says tomorrow's trip is cancelled because of a storm warning. The school's social account hasn't posted about it yet. A friend says, "It's not on their account, so it's fake." What does the evidence show?
* The website is official, so it's likely real: one channel can lag behind another | Yes. A post missing from one channel means "not there yet", not "fake". The school's own website is strong evidence.
- It's fake: a real announcement would appear on every official channel at the same moment | Channels update at different times. A missing post isn't proof of a fake when another official source confirms it.
- Nobody can know yet, so share it with the class and let everyone decide | Sharing an unchecked claim spreads it. Here an official source already confirms it.
```

```choice
prompt: Leila decided the concert-ticket clip is a scam. Which new evidence should make her look at it again?
* The singer's official account posts the same offer, linking to her own website | Yes. Confirmation from the accountable source would change the decision. Even then, Leila would check that the link really goes to the singer's site.
- The clip gets a million more shares overnight, and the comments say it's real | Shares and comments measure popularity, not truth. They shouldn't change her decision.
- A new version of the clip appears where the voice sounds even more natural | Voice clones can sound natural. How it sounds isn't evidence either way.
```

### Check
```choice
prompt: What is the most reliable way to check a surprising video?
- Look closely for glitches in hands and eyes | Glitch-spotting is unreliable now: fakes can look perfect.
* Check where it came from and whether trusted sources confirm it | Yes. Evidence outside the video is far stronger than clues inside it.
- See how many people have shared it | Shares measure popularity, not truth.
```

### Remember
- Clues inside a picture or video are **weak evidence**.
- **Unconfirmed** isn't the same as **proven fake**. Ask which evidence would change your mind.
- Check **the source**, **trusted confirmation** and **provenance** when it exists.
- Pause before you share. Urgency is a warning sign.

## Lesson: Verify, don't forward
{"id": "youth-m3-l2", "minutes": 20, "objectives": ["Use lateral reading to check a claim", "Choose a responsible action when a fake targets someone you know"], "evidence": ["intl-ai-safety-report", "unesco-ai-ethics"]}

### Learn
Fact-checkers use a technique called **lateral reading**: instead of staring at the content, they open new tabs and read what **other** sources say about it and about who posted it. It takes a minute and works better than any glitch-spotting.

When a fake targets a **real person you know**, the stakes are higher. A fake image of a classmate can humiliate and hurt them, even after people learn it's fake. Responsible steps:

1. **Don't share it**, not even to say "look how fake this is."
2. **Report it** on the platform.
3. **Tell a trusted adult** at school or home, especially if a classmate is targeted.
4. **Support the person** affected.

### Example
A video appears in the Grade 10 chat. It seems to show the principal announcing that school is cancelled tomorrow. It has the school logo and the principal's voice.

Theo reads laterally: the school website and its official social account say nothing. A teacher confirms school is open. Theo replies in the chat: "Checked the school website, this isn't real. Please don't forward it." The fake stops spreading in his group.

### Try it
```scenario
title: The fake in the group chat
view: chat
intro: You're in a class group chat. A message arrives.

# n1
say: Unknown number | 😂 look what Maya did at the party, send it to everyone
situation: The message has an image of your classmate Maya in an embarrassing situation. It looks real, but Maya wasn't at any party last weekend.
question: What do you do?
- unsafe | Forward it to a few friends to ask if it's real | Forwarding spreads it, even when you're asking a question. Every share can hurt Maya more.
  | n2
- best | Don't share it. Report it, and tell a trusted adult that a classmate is being targeted | You stopped the spread and got help. Telling an adult protects Maya and others.
  | n3
- ok | Reply "this is fake" in the chat but do nothing else | Saying it's fake helps, but the image is still circulating and nobody who can act knows.
  | n4

# n2
end: bad
outcome: By evening, the image is in three other chats. Maya finds out from someone at another school.
debrief: Sharing to "check" still spreads harm. Check without sharing: read laterally, and bring in an adult.

# n3
end: good
outcome: The school removes the image from the chat, contacts the families involved, and supports Maya. The fake stops spreading.
debrief: Don't share, report, tell a trusted adult, support the person. That's how fakes lose their power.

# n4
end: mixed
outcome: Some people stop sharing, but the image keeps moving in other chats and Maya doesn't get support.
debrief: Speaking up is good. Pair it with reporting and telling an adult so the harm actually stops.
```

### Check
```choice
prompt: What is "lateral reading"?
- Reading a post very slowly from left to right | Careful reading helps, but lateral reading means leaving the post.
* Opening other sources to check what they say about the claim and who posted it | Yes. Fact-checkers trust what other sources say more than how a post looks.
- Asking an AI chatbot whether the post is real | A chatbot can be wrong too. Check accountable sources.
```

### Remember
- **Read laterally**: check what other sources say about a claim and its poster.
- When a fake targets someone: **don't share, report, tell an adult, support them**.
- Sharing to ask "is this real?" still spreads it.

## Practice: Check the AI summary
{"id": "youth-m3-p", "minutes": 10}

You asked a fictional AI study helper to summarize a news event. Compare its claims with two sources you trust.

```sort
prompt: For each claim in the AI summary, what do the sources say?
categories: yes = A source supports it | no = No source mentions it | contra = A source contradicts it
source: City News | The library flooded on Monday after a pipe burst. It will reopen in two weeks. No one was hurt.
source: Library website | A burst pipe damaged the ground floor on Monday. We expect to reopen in about two weeks. Online services continue.
- The library flooded after a pipe burst -> yes | Both sources say so.
- The library will reopen in about two weeks -> yes | Both sources agree.
- Three staff members were injured -> contra | City News says no one was hurt. The summary invented a harmful detail.
- The mayor blamed the city's budget cuts -> no | Neither source mentions the mayor. An unsupported claim must not be repeated as fact.
- Online services are still available -> yes | The library's own website says so, and nothing contradicts it.
```

```choice
prompt: What should you do with the AI summary?
* Use only the supported claims, and drop or correct the others before sharing | Yes. AI summaries can invent details, so check every claim that matters.
- Share it: most of it is right | "Mostly right" still spreads false and harmful claims.
- Throw it away and never use AI summaries | They can be useful as a starting point. The habit that matters is checking.
```
