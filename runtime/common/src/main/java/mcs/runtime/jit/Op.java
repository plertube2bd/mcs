package mcs.runtime.jit;

import com.mojang.brigadier.context.CommandContext;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.arguments.NbtPathArgument.NbtPath;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.Tag;
import net.minecraft.resources.Identifier;
import net.minecraft.world.scores.Objective;
import net.minecraft.world.scores.ScoreAccess;
import net.minecraft.world.scores.ScoreHolder;

/** One parsed line of a function: execute conditions, result stores and a command. */
final class Op {
    /** A (holder, objective) pair; the live score is looked up once per run. */
    static final class Slot {
        final ScoreHolder holder;
        final String objectiveName;
        long run = -1;
        Objective objective;
        ScoreAccess access;

        Slot(String holder, String objective) {
            this.holder = ScoreHolder.forNameOnly(holder);
            this.objectiveName = objective;
        }
    }

    /** A storage path. */
    record Data(Identifier storage, NbtPath path) {}

    /** execute if|unless … */
    record Cond(boolean expect, Slot a, int compare, Slot b, int min, int max, Data data) {
        static final int MATCHES = 0, LT = 1, LE = 2, EQ = 3, GE = 4, GT = 5, DATA = 6;
    }

    /** execute store result|success … */
    record Store(boolean success, Slot score, Data data, String type, double scale) {}

    enum Kind {
        NONE,       // execute … without run: the result of the conditions
        SET, ADD, REMOVE, GET, OPERATION,
        DATA_VALUE, DATA_FROM, DATA_REMOVE, DATA_GET,
        CALL, CALL_MACRO,
        FAST,       // mcs fast <op> …: run in Java
        RETURN, RETURN_FAIL, RETURN_RUN,
        COMMAND     // a whitelisted vanilla command, parsed once and run directly
    }

    Cond[] conds = new Cond[0];
    /** Index of the first condition written after `store` (a false one still stores a failure only without `run`). */
    int condsBeforeStore;
    Store[] stores = new Store[0];
    Kind kind = Kind.NONE;

    Slot target, source;
    int value;
    char operation;          // = + - * / % < > S(wap)
    Data data, from;
    String mode;             // set | append | prepend
    Tag tag;
    double scale = 1;
    boolean scaled;
    Identifier function;
    CompoundTag args;        // CALL_MACRO with literal arguments (else they come from `from`)
    String[] fastArgs;       // FAST (the op name is in `command`)
    Op inner;                // RETURN_RUN
    String command;
    CommandContext<CommandSourceStack> parsed;
}
