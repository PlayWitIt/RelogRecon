package net.slotguard;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.widget.ButtonWidget;
import net.minecraft.client.gui.widget.TextFieldWidget;
import net.minecraft.text.Text;

import java.util.function.Consumer;

/** Asks for a name for a saved layout. */
public class SavePresetScreen extends Screen {
    private final Screen parent;
    private final Consumer<String> onSave;
    private String name;

    public SavePresetScreen(Screen parent, String suggestion, Consumer<String> onSave) {
        super(Text.literal("Save layout as preset"));
        this.parent = parent;
        this.name = suggestion;
        this.onSave = onSave;
    }

    @Override
    protected void init() {
        int x = width / 2 - 100;
        int y = height / 2 - 20;
        TextFieldWidget field = new TextFieldWidget(textRenderer, x, y, 200, 20, Text.literal("Preset name"));
        field.setMaxLength(32);
        field.setText(name);
        ButtonWidget save = ButtonWidget.builder(Text.literal("Save"), b -> {
            onSave.accept(name.trim());
            close();
        }).dimensions(x, y + 26, 98, 20).build();
        save.active = !name.isBlank();
        field.setChangedListener(t -> {
            name = t;
            save.active = !t.isBlank();
        });
        addDrawableChild(field);
        addDrawableChild(save);
        addDrawableChild(ButtonWidget.builder(Text.literal("Cancel"), b -> close()).dimensions(x + 102, y + 26, 98, 20).build());
        setInitialFocus(field);
    }

    @Override
    public void render(DrawContext ctx, int mouseX, int mouseY, float delta) {
        ctx.fill(0, 0, width, height, 0xC8090D13);
        ctx.drawTextWithShadow(textRenderer, title, width / 2 - 100, height / 2 - 34, 0xFFE6EDF3);
        super.render(ctx, mouseX, mouseY, delta);
    }

    @Override
    public void close() {
        client.setScreen(parent);
    }
}
