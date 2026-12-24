package mcs.runtime;

import com.mojang.brigadier.CommandDispatcher;
import com.mojang.brigadier.context.CommandContext;
import com.mojang.brigadier.context.ContextChain;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import com.mojang.brigadier.tree.CommandNode;
import com.mojang.brigadier.tree.RootCommandNode;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.execution.ChainModifiers;
import net.minecraft.commands.execution.CustomCommandExecutor;
import net.minecraft.commands.execution.ExecutionControl;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.server.MinecraftServer;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.mojang.brigadier.arguments.StringArgumentType.getString;
import static mcs.runtime.Compat.greedyString;
import static net.minecraft.commands.Commands.argument;
import static net.minecraft.commands.Commands.literal;

/**
 * /<namespace>:<function> [macro arguments] runs a datapack function (like /function, same permission).
 * Hidden: paths with a segment starting with "__", minecraft:*, and in MC# packs the compiler's own
 * sub-functions (main/_fn1, _wait0 …: "_" segments that are not MC# methods).
 */
final class Shortcuts {
    private Shortcuts() {}

    private static final Set<String> installed = new HashSet<>();
    private static RootCommandNode<?> installedIn;

    static boolean hidden(Identifier id) {
        if (id.getNamespace().equals("minecraft")) return true;
        String[] segs = id.getPath().split("/");
        for (String s : segs) if (s.startsWith("__")) return true;
        Symbols.Pack p = Symbols.pack(id.getNamespace());
        if (p != null && p.functionByPath(id.toString()) == null)
            for (String s : segs) if (s.startsWith("_")) return true;
        return false;
    }

    static void install(MinecraftServer s) {
        List<RootCommandNode<?>> roots = Compat.roots(s);
        if (installedIn == roots.getFirst()) removeInstalled(roots);   // same commands (e.g. only the functions were reloaded)
        installed.clear();
        installedIn = roots.getFirst();
        if (!McsRuntime.config().shortcuts) return;
        CommandDispatcher<CommandSourceStack> d = new CommandDispatcher<>();
        for (Identifier id : s.getFunctions().getFunctionNames()) {
            if (hidden(id)) continue;
            String name = id.toString();
            if (roots.getFirst().getChild(name) != null) continue;   // never shadow a real command
            d.register(literal(name)
                .requires(Compat.level(2))
                .executes(new Run(name, false))
                .then(argument("arguments", greedyString()).executes(new Run(name, true))));
            installed.add(name);
        }
        List<RootCommandNode<?>> added = Compat.convert(d);
        for (int i = 0; i < roots.size(); i++) addAll(roots.get(i), added.get(i));
        if (!installed.isEmpty()) McsRuntime.LOG.info("MC# runtime: {} function shortcuts (/<namespace>:<function>)", installed.size());
    }

    @SuppressWarnings("unchecked")
    private static <S> void addAll(RootCommandNode<S> root, RootCommandNode<?> from) {
        for (CommandNode<?> n : from.getChildren()) root.addChild((CommandNode<S>) n);
    }

    private static void removeInstalled(List<RootCommandNode<?>> roots) {
        for (RootCommandNode<?> root : roots) {
            ((Map<?, ?>) Reflect.get(root, "children")).keySet().removeAll(installed);
            ((Map<?, ?>) Reflect.get(root, "literals")).keySet().removeAll(installed);
        }
    }

    /** Runs "function <id> [arguments]" in order, like the /function command. */
    private record Run(String function, boolean withArgs) implements CustomCommandExecutor.CommandAdapter<CommandSourceStack> {
        private String command(CommandContext<CommandSourceStack> c) {
            return "function " + function + (withArgs ? " " + getString(c, "arguments") : "");
        }

        @Override
        public void run(CommandSourceStack src, ContextChain<CommandSourceStack> chain, ChainModifiers mods, ExecutionControl<CommandSourceStack> control) {
            try {
                McsCommands.queue(src, command(chain.getTopContext()), control);
            } catch (CommandSyntaxException e) {
                src.sendFailure(Component.literal(e.getMessage()));
            }
        }

        @Override
        public int run(CommandContext<CommandSourceStack> c) {
            c.getSource().getServer().getCommands().performPrefixedCommand(c.getSource(), command(c));
            return 1;
        }
    }
}
