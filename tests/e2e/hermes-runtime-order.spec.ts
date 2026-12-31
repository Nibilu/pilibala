import { expect, json, test } from "./agent-configuration.shared";

test("Hermes runtime shows connection before native provider/model settings on ACP and CLI", async ({ page, request }) => {
  const company = await json(await request.post("/api/companies", {
    data: { name: `Hermes Runtime ${Date.now()}` },
  }));
  const agent = await json(await request.post(`/api/companies/${company.id}/agents`, {
    data: {
      name: "Hermes runtime order",
      role: "engineer",
      adapterType: "hermes_local",
      adapterConfig: { model: "" },
      runtimeConfig: { heartbeat: { enabled: false, wakeOnDemand: false } },
    },
  }));

  await page.goto(`/${company.issuePrefix}/agents/${agent.urlKey}/runtime`);
  const connectionChoice = page.getByText("Choose a managed connection", { exact: true });
  const nativeProvider = page.getByRole("combobox", { name: "Model provider", exact: true });
  const engine = page.getByLabel("Execution engine", { exact: true });

  await expect(connectionChoice).toBeVisible();
  await expect(nativeProvider).toBeVisible();
  // Fork divergence: the upstream schema 'Provider' select is suppressed for
  // hermes_local; the pilibala provider surface is the only provider control.
  await expect(page.getByText("Provider", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Model", { exact: true })).toBeVisible();
  await expect(engine).toBeVisible();
  for (const value of ["acp", "cli"]) {
    await engine.selectOption(value);
    await expect(engine).toHaveValue(value);
    await expect(connectionChoice).toBeVisible();
    await expect(nativeProvider).toBeVisible();
    await expect(page.getByText("Model", { exact: true })).toBeVisible();
    const connectionBeforeProvider = await connectionChoice.evaluate((connection, provider) => {
      return Boolean(connection.compareDocumentPosition(provider) & Node.DOCUMENT_POSITION_FOLLOWING);
    }, await nativeProvider.elementHandle());
    expect(connectionBeforeProvider, `connection precedes provider for engine=${value}`).toBe(true);
  }
  await expect(page.getByText("Advanced: Connect a provider account", { exact: true })).toHaveCount(0);
});
