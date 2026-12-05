# 5. Classes and objects

MC# classes are written like C#, but an object is a **set of scores**, not memory. Three rules follow from that.

## Example: a bag with a capacity

[`examples/t05_classes.mcs`](examples/t05_classes.mcs):

```csharp
class Bag
{
    public NArray<int> Items = new NArray<int>();
    public int Limit;
    public Bag(int limit) { Limit = limit; }

    public bool Put(int item)
    {
        if (Items.Length >= Limit) return false;
        Items.Add(item);
        return true;
    }
}

public static void Main()
{
    var bag = new Bag(2);
    bool a = bag.Put(10);
    bool b = bag.Put(20);
    bool c = bag.Put(30);                       // full
    m.Console.WriteLine($"{a} {b} {c} -> {bag.Items}");

    Bag same = bag;                             // the same object
    same.Items.RemoveAt(0);
    m.Console.WriteLine($"bag={bag.Items} same={same.Items}");
}
```

```
[t0] True True False -> [10, 20]
[t0] bag=[20] same=[20]
```

Changing an `NArray` field inside an instance method (`Items.Add`) stays in the object. No workaround such as a static class is needed.

## Rule 1: fields are scores, methods are functions

- `bag.Limit` is one score (`$main.bag.Limit`); reading or writing it costs one command.
- `NArray` and `NString` fields are in NBT storage.
- `bag.Put(10)` is a function call: the object is copied to the method and, if the method may change it, copied back. These all count as changes:
  - assigning a field, `++`, `--`
  - `Add`, `Insert`, `RemoveAt`, `Pop`, `Clear` or element assignment on an `NArray` field
  - calling another instance method, or passing `this` or a field to another method

## Rule 2: references are fixed at compile time

`Bag same = bag;` makes `same` **the same object** (as in C#). But a run-time condition cannot change which object it is:

```csharp
Bag x = bag;
if (k > 3) x = other;     // error: cannot point to different objects depending on a condition
```

Copy the fields instead, or handle the two objects separately. There is no `null`.

## Rule 3: objects inside objects are embedded

```csharp
class Rect { public Vec Min = new Vec(0, 0); public Vec Max = new Vec(1, 1); }
```

One `Rect` holds the fields of two `Vec`s. So a class cannot have itself as a field (no linked lists). Use `NArray` for variable-length data.

## Static class or instance?

| Situation | Choose |
|---|---|
| one per game (current round, settings) | static class (`static class Round { public static int number; }`) |
| several of the same shape (bags, per-team data) | instances of a class |
| data attached to each entity in the world | entity class (`[Entity(...)] partial class Unit : EntityObject`, [language guide](../language.md#entity-classes)) |

## Summary

- An object is a set of scores; fields changed in instance methods (`NArray` too) stay changed.
- References are fixed at compile time: no conditional reassignment, no `null`.
- Specification: [12 Classes and objects](../spec.md#12-classes-and-objects)

Next: [6. Who runs it, and where](06-context.md)
