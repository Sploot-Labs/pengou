import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runMigrations, startTestDb } from '@splootlabs/db'
import { buildTestApp } from './testing/test-app.js'
import { ROUTE_INVENTORY } from './testing/route-inventory.fixture.js'

let ctx: Awaited<ReturnType<typeof startTestDb>>

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
}, 120_000)

afterAll(async () => {
  await ctx?.stop()
})

describe("inventaire des routes ouvertes aux clés d'API", () => {
  it("correspond exactement aux routes enregistrées : une route ajoutée doit être déclarée dans l'inventaire", async () => {
    const { app, routes } = await buildTestApp(ctx)
    await app.ready()
    expect(Object.fromEntries(routes)).toEqual(ROUTE_INVENTORY)
    await app.close()
  })
})
