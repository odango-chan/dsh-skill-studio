---
name: ca-author-echo
description: A small Python Skill sample for the CA Author browser preview.
---

# CA Author Echo

Open the Python source in this package when exploring how a Skill is authored.

## References

- [Echo profile](references/profile.md)
- [Completion notes](references/completion.md)
- [A missing reference](references/missing.md)
- [A reference outside the Workspace](../../../../../../../outside.md)

The frontmatter above is shown in the Preview card, and the list is rendered from this same file.

## Authoring contract

```yaml
name: ca-author-echo
procedure: scripts/procedure.py
phases:
  - preconditions
  - operation
  - observation
  - postconditions
```

```python
def when(request: dict) -> bool:
    """Precondition: the request asks for an echo."""
    return request.get("intent") == "echo"
```

