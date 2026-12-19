import { expect, test } from "vite-plus/test";
import { DESCRIPTION } from "../src/bot/commands/help.ts";
import { commandDefinitions } from "../src/bot/definitions.ts";
import { OptionType } from "../src/bot/types.ts";

test("ヘルプに、登録しているすべてのコマンドとオプションが載っている", () => {
  for (const command of commandDefinitions) {
    const subcommands = (command.options ?? []).filter((o) => o.type === OptionType.SUB_COMMAND);
    const entries =
      subcommands.length > 0
        ? subcommands.map((s) => ({ name: `/${command.name} ${s.name}`, options: s.options }))
        : [{ name: `/${command.name}`, options: command.options }];
    for (const { name, options = [] } of entries) {
      // 見出しの行から、次のコマンドまたは見出しの手前まで
      const section = DESCRIPTION.split(/\n(?=`\/|###)/).find((s) => s.startsWith(`\`${name}\``));
      expect(section, name).toBeDefined();
      // public は全コマンド共通の説明にまとめている
      for (const option of options.filter((o) => o.name !== "public")) {
        expect(section, `${name} の ${option.name}`).toContain(`\`${option.name}\``);
      }
    }
  }
  // Discord の埋め込みの上限を超えると、ヘルプ全体が表示されなくなる
  expect(DESCRIPTION.length).toBeLessThanOrEqual(4096);
});
