---
{"id": "junior-m1", "number": 1, "title": "How AI learns", "objective": "Explain how AI learns patterns from examples, and how that differs from human thinking."}
---
## Lesson: Inputs, outputs and patterns
{"id": "junior-m1-l1", "minutes": 12, "objectives": ["Tell an AI system's input from its output", "Explain that AI learns patterns from many examples"], "evidence": ["what-is-ai", "oecd-ai-definition"]}

### Learn
An AI system takes something in and gives something back:

- The **input** is what goes in: a photo, a question, a sound.
- The **output** is what comes out: a label, an answer, a suggestion.

How does it know what to give back? It was **trained on examples**. People showed it thousands of examples, often with labels, such as photos marked "maple leaf" or "oak leaf". The AI found **patterns** in them: shapes, colours, lines. When a new photo comes in, it looks for the same patterns and makes its best guess.

That is why AI can be very good at things it has seen many examples of, and surprisingly bad at things it hasn't.

### Example
Priya's class uses a fictional app called **LeafSpotter**. You take a photo of a leaf (the input) and it tells you the tree (the output).

LeafSpotter learned from thousands of leaf photos, each labelled with the tree's name. It noticed patterns: maple leaves have pointy lobes, oak leaves have rounded ones.

When Priya photographs a leaf from the school yard, LeafSpotter says, "Maple, 92% sure." Then Kofi photographs a leaf covered in mud. LeafSpotter says, "Oak, 51% sure." It was a maple. The mud hid the pattern it had learned.

### Try it
```sort
prompt: For each AI system, is this the input or the output?
categories: input = Input (what goes in) | output = Output (what comes out)
- A photo of a leaf you took -> input | The photo goes into LeafSpotter.
- "Maple leaf, 92% sure" -> output | That's the label LeafSpotter gives back.
- The words you say to a voice assistant -> input | Your voice goes in.
- A list of songs suggested for you -> output | The suggestions come out of the music app.
- A drawing of a cat you upload -> input | Your drawing goes in.
- "This message might be spam" -> output | A warning label is the email filter's output.
```

### Check
```choice
prompt: Why did LeafSpotter get the muddy leaf wrong?
- It doesn't like mud | AI doesn't have likes or dislikes. Something else happened.
* The mud hid the patterns it learned from its examples | Yes. AI matches patterns it has seen before. When they are hidden or new, it can guess wrong.
- Someone told it to make a mistake | Nobody told it to. It made its best guess, and the guess was wrong.
```

### Remember
- **Input** goes in, **output** comes out.
- AI learns **patterns** from lots of **examples**.
- It can be wrong when something doesn't match the examples it learned from.

## Lesson: Predicting is not the same as understanding
{"id": "junior-m1-l2", "minutes": 12, "objectives": ["Compare human reasoning with a model that predicts from examples"], "evidence": ["what-is-ai"]}

### Learn
When you type "Happy" into a phone, it might suggest "birthday". It **predicts** the next word, because "happy birthday" appeared in lots of the examples it learned from. It doesn't know whose birthday it is, or whether there is any birthday at all.

People think differently. You use **reasons**, your own **experience** and what you know about other people's **feelings**, and you can explain **why** you decided something.

AI that predicts can be very useful. But a prediction is a guess based on patterns, not understanding. That's why people should stay in charge of important decisions.

### Example
Theo's little sister dresses their cat in a puppy costume with floppy ears. Theo laughs: obviously it's still a cat. He knows cats, he saw his sister put the costume on, and he knows it's a joke.

A photo app labels the picture "dog". It has seen thousands of photos where floppy ears meant dog. It can't know about the costume or the joke. It only sees the pattern.

### Try it
```sort
prompt: Who is doing this: a person reasoning, or an AI predicting from patterns?
categories: person = A person reasoning | model = An AI predicting from patterns
- Knows a friend is sad because she said her pet is sick -> person | Understanding someone's feelings from what they tell you is human reasoning.
- Suggests "birthday" after you type "happy" -> model | It predicts the next word from patterns in examples.
- Labels a cat in a puppy costume as a dog -> model | It matched the floppy-ears pattern without understanding the costume.
- Understands a joke because of something funny that happened at lunch -> person | Jokes depend on shared experience and context.
- Recommends a video because you watched three similar ones -> model | It predicts what you'll click from patterns in what you watched.
```

### Check
```choice
prompt: Why did the photo app call the cat a dog?
- It is trying to trick Theo | The app isn't trying to do anything. It's matching patterns.
* It matched a pattern (floppy ears) without understanding the costume | Yes. It predicts from patterns. It doesn't understand jokes or costumes.
- Cats and dogs are the same | They aren't! The app's guess was based on a misleading pattern.
```

### Remember
- AI **predicts** from patterns. People **reason** with experience, feelings and context.
- A prediction can sound sure and still be wrong.

## Practice: Train a toy model
{"id": "junior-m1-p", "minutes": 12}

You're helping the class train a toy model that sorts photos of fruit into "apple" and "banana". Put the steps in the right order, then decide what to do when it makes a mistake.

```sequence
prompt: Put the training steps in order.
explain: Gather examples, label them, let the model find patterns, test it on new photos it has never seen, then fix problems by adding better examples.
- Collect lots of photos of apples and bananas | More examples, and more kinds of examples, help the model learn.
- Label each photo "apple" or "banana" | Labels tell the model what each example is.
- Let the model find patterns in the labelled photos | It learns colours and shapes that go with each label.
- Test it with new photos it has never seen | Testing shows whether it really learned, or only remembered.
- Fix mistakes by adding better examples | If it fails on green apples, add more green apples.
```

```choice
prompt: The toy model calls every green apple a banana. What is the best fix?
- Tell everyone green apples are bananas | The model is wrong, not the apples!
* Add labelled photos of green apples to the examples | Yes. It probably saw only red apples. More varied examples help it learn.
- Stop using photos | Photos aren't the problem. The examples were missing something.
```

Now try an experiment. Change the examples, and predict what each model will do with a fruit it has never seen.

```choice
prompt: Model A learned from red apples and yellow bananas only. Model B learned from apples and bananas of every colour, shape and size. Then both see a photo of a green pear. What do you predict?
* Both pick "apple" or "banana", the only labels they learned | Yes. A model can only choose from the labels it was taught. More examples made Model B better at apples and bananas, but nobody taught either model the word "pear".
- Model B says "pear", because it learned from more kinds of fruit | More examples help with apples and bananas. But "pear" was never one of its labels, so it can't choose it.
- Both refuse to answer, because pears were never in their photos | These toy models always pick one of their labels, even for something brand new.
```

```choice
prompt: Model B says: "Banana. 97% sure." The photo is still the green pear. What does the 97% tell you?
* How strongly the photo matched a pattern, which isn't the same as being right | Yes. A confidence number can be high and still wrong, especially for something the model never learned about. Check the answer yourself.
- That the answer is right, since anything over 90 is nearly certain | A high number can still be wrong. Here the model is 97% sure, and it's wrong.
- That 97 out of 100 people would agree with the model | The number comes from the model's patterns, not from people.
```
