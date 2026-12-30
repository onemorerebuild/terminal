# Hand over

Whoever reads it did not follow your search. They have to know what was asked, what is true, how far to trust it and where the holes are.

```markdown
**Question:** the sharp question.

**Answer:** the answer first, each sentence with its proof next to it.
Or: Not found.

**How sure:** measured / read in the source / only said by others, and what could make it wrong.

**Not looked at:** what you left out, and why.
```

`research_handover` has a field for each, only how sure it is goes with the answer.

No story of the search. What you tried only belongs in it when the answer is "not found".

## Wrong

> I looked into it thoroughly. It seems the library should handle this fine, so I recommend going ahead.

## Right

> **Question:** Does `tool` 2.1.0 follow symlinks without a flag?
> **Answer:** Yes: `tool --version` gave `2.1.0`, and `tool /tmp/t/link` gave `f`, the file in the folder the link points to.
> **How sure:** measured, one link to a folder on Linux.
> **Not looked at:** a link to a link, other systems.

## Check yourself

- [ ] Are all the parts there: question, answer with proof, how sure, not looked at?
- [ ] Is the question answered, and not one next to it?
- [ ] Is "Not looked at" filled in honestly? It is almost never empty.
