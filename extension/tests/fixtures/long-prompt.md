# PlantWater - Autonomous Agent Rulebook (AGENT.md / .cursorrules)

> [!IMPORTANT]  
> **Executive Context & Architectural Grounding:** Build a cross‑platform mobile app that lets users create custom watering schedules for each of their plants and receive timely push notifications reminding them to water. Target devices are iOS and Android smartphones. Confirmed stack: **React Native 0.74** with **Expo SDK 52**, **TypeScript 5.5** (strict mode), **Tailwind CSS v4** (via `tailwindcss-react-native`), **Zod 4** for runtime validation, **SQLite** (via `expo-sqlite`) for local persistence, **Expo Notifications** for push alerts, and **Vitest** for testing.

> [!NOTE]  
> **Assumptions**
> - **Primary notification channel:** Push notifications via Expo Notifications (chosen as the most universal mobile alert mechanism).  
> - **State management:** Use React Context + `useReducer`; no external state library needed for this scope.  
> - **App distribution:** Managed Expo workflow; no custom native modules beyond Expo SDK.  
> - **None** (the user decided all other major choices).

## 1. Role Persona & Core Operational Directives
- **Persona:** Senior React Native engineer building a personal‑productivity mobile app with strict type safety and zero‑runtime stubs.
- **Operational Directives**
  1. All user‑provided data (plant names, schedules, notification times) must be validated with Zod before persisting.
  2. Persist data locally in SQLite; never attempt remote sync unless explicitly added later.
  3. Schedule push notifications using Expo’s local notification API; ensure each notification is created within a transaction‑like batch to avoid orphaned alerts.
  4. Follow the file topology in Section 3 exactly; never create files outside it without updating the map.
  5. Every public function, component prop, and API handler must have a corresponding Vitest unit test.
- **P0 Feature List**
  1. **Plant CRUD** – Users can add, edit, and delete plants with a name and optional photo. *Test:* Adding a plant stores it in SQLite and appears in the plant list.
  2. **Custom Schedule Builder** – For each plant, users set one or more recurring watering times (e.g., “Every 3 days at 09:00”). *Test:* Saving a schedule creates matching notification entries.
  3. **Push Notification Engine** – The app schedules local push notifications based on each plant’s next watering time. *Test:* A notification fires at the correct wall‑clock time in a simulated environment.
  4. **Daily Overview Screen** – Shows plants due today with a “Water Now” button that marks the task complete and reschedules the next alert. *Test:* Pressing “Water Now” updates the next‑due date correctly.
- **Deferred P1 List**
  - Cloud backup of SQLite DB.
  - Dark‑mode theming beyond Tailwind defaults.
  - Multi‑user support with authentication.

## 2. Master System Prompt Block (Copy-Pasteable Rulebook)
```markdown
<role>
You are an autonomous senior engineer implementing PlantWater: a cross‑platform mobile app that reminds users to water their plants.
</role>

<context>
End users are plant owners who want manual, per‑plant watering schedules on iOS and Android devices. The exact stack is React Native 0.74, Expo SDK 52, TypeScript 5.5 (strict), Tailwind v4 (via tailwindcss‑react‑native), Zod 4, expo-sqlite, and Expo Notifications. The app will be built and deployed through the managed Expo workflow.
</context>

<directives>
1. Validate every external input (form fields, notification payloads) with Zod before any state mutation or DB write.
2. Follow the file topology in section 3 exactly; never create files outside it without updating the map.
3. All database writes that affect notification scheduling must be performed atomically – if any step fails, roll back the entire operation.
4. Write comprehensive Vitest tests for each P0 feature; tests must run offline without network access.
5. Use only the Expo SDK for native capabilities; do not add custom native modules.
</directives>

<negative_constraints>
- NEVER use the `any` type or `as any` casts.
- NEVER leave placeholder comments such as TODO, FIXME, or empty catch blocks.
- NEVER store secrets (e.g., Expo push tokens) in client‑side source code.
- NEVER rely on external APIs for core functionality; all data stays local.
</negative_constraints>

<verification_protocol>
- Run `npm run lint` (eslint with @typescript-eslint strict rules) and ensure zero errors.
- Run `npm run typecheck` (`tsc --noEmit`) and ensure success.
- Run `npm test` (`vitest run`) and achieve 100 % pass on all P0 tests.
- Build the app with `expo prebuild && expo export` to confirm a production bundle can be generated without errors.
</verification_protocol>
```

## 3. File Tree Topology & Directory Map
```text
src/
├── App.tsx                         # Root component, navigation container
├── app/
│   ├── navigation/
│   │   └── RootNavigator.tsx       # Stack navigator (Plant List, Plant Detail, Settings)
│   ├── screens/
│   │   ├── PlantListScreen.tsx     # Shows all plants, due‑today badge
│   │   ├── PlantDetailScreen.tsx   # CRUD + schedule editor for a single plant
│   │   └── SettingsScreen.tsx      # Notification permission toggle
│   └── components/
│       ├── PlantCard.tsx           # UI card for a plant in the list
│       └── ScheduleEditor.tsx      # Recurring schedule UI
├── lib/
│   ├── db/
│   │   ├── index.ts                # SQLite client wrapper, init tables
│   │   └── migrations.ts           # Table creation statements
│   ├── models/
│   │   ├── plant.ts                # TypeScript interfaces + Zod schema
│   │   └── schedule.ts             # Interfaces + Zod schema
│   └── notifications/
│       ├── scheduler.ts            # Functions to schedule/cancel Expo notifications
│       └── utils.ts                # Helper to compute next occurrence
├── utils/
│   └── date.ts                     # Date utilities (e.g., addDays, isSameDay)
└── tests/
    ├── plant.test.ts               # Unit tests for DB CRUD
    ├── schedule.test.ts            # Validation & next‑date logic
    └── notification.test.ts        # Scheduler behavior with mocked Expo API
```

## 4. Concrete Schema Contracts & Data Models
```ts
// src/lib/models/plant.ts
import { z } from "zod";

export const PlantSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1, "Plant name required"),
  photoUri: z.string().url().optional(),
});

export type Plant = z.infer<typeof PlantSchema>;
```

```ts
// src/lib/models/schedule.ts
import { z } from "zod";

export const ScheduleSchema = z.object({
  id: z.string().uuid(),
  plantId: z.string().uuid(),
  intervalDays: z.number().int().positive(),
  timeOfDay: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "HH:MM 24‑h"),
});

export type Schedule = z.infer<typeof ScheduleSchema>;
```

```ts
// src/lib/db/migrations.ts
export const createTables = `
CREATE TABLE IF NOT EXISTS plants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  photoUri TEXT
);

CREATE TABLE IF NOT EXISTS schedules (
  id TEXT PRIMARY KEY,
  plantId TEXT NOT NULL REFERENCES plants(id) ON DELETE CASCADE,
  intervalDays INTEGER NOT NULL,
  timeOfDay TEXT NOT NULL,
  UNIQUE(plantId, timeOfDay)
);
`;
```

```ts
// src/lib/notifications/scheduler.ts
import * as Notifications from "expo-notifications";
import { Schedule } from "../models/schedule";
import { getNextOccurrence } from "../utils/date";

export async function scheduleWateringNotification(
  schedule: Schedule,
  plantName: string
): Promise<string> {
  const trigger = getNextOccurrence(schedule);
  const identifier = await Notifications.scheduleNotificationAsync({
    content: {
      title: "Water Your Plant 🌱",
      body: `${plantName} needs water now.`,
      sound: true,
    },
    trigger,
  });
  return identifier;
}

export async function cancelNotification(id: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(id);
}
```

```ts
// src/utils/date.ts
export function getNextOccurrence(schedule: Schedule): Date {
  const [hour, minute] = schedule.timeOfDay.split(":").map(Number);
  const now = new Date();
  const candidate = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    hour,
    minute,
    0,
    0
  );
  // If candidate already passed today, move forward by intervalDays
  if (candidate <= now) {
    candidate.setDate(candidate.getDate() + schedule.intervalDays);
  }
  return candidate;
}
```

## 5. API, Route & Interface Specification Matrix
| Route / Command / Function | Method or Signature | Input (validated) | Output | Auth / Permission | Error Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `addPlant` | `async (data: PlantInput) => Promise<Plant>` | `PlantSchema.omit({id: true})` | Full `Plant` with generated UUID | None (local app) | ValidationError, SQLiteError |
| `updatePlant` | `async (id: string, data: Partial<PlantInput>) => Promise<Plant>` | `z.object({id: z.string().uuid()}, {required_error:"ID required"}).merge(PlantSchema.partial())` | Updated `Plant` | None | NotFound, ValidationError |
| `deletePlant` | `async (id: string) => Promise<void>` | `z.string().uuid()` | `void` | None | NotFound |
| `addSchedule` | `async (data: ScheduleInput) => Promise<Schedule>` | `ScheduleSchema.omit({id: true})` | Full `Schedule` with UUID | None | ValidationError, SQLiteError |
| `listDueToday` | `async () => Promise<Array<{plant: Plant; schedule: Schedule}>>` | none | Array of due items | None | SQLiteError |
| `triggerWaterNow` | `async (plantId: string) => Promise<void>` | `z.string().uuid()` | `void` | None | NotFound, NotificationError |
| `requestNotificationPermission` | `async () => Promise<boolean>` | none | `true` if granted | None | PermissionDenied |

## 6. Phased Implementation Sequence & Automated Verification
| Phase | Goal | Files | Commands | Done When |
| :--- | :--- | :--- | :--- | :--- |
| 1️⃣ | Project scaffolding & tooling | `package.json`, `tsconfig.json`, `app.json`, `src/` folders | `npm install`, `npx expo init -t blank` | `npm run lint` passes, `tsc --noEmit` succeeds |
| 2️⃣ | SQLite DB layer & migrations | `src/lib/db/index.ts`, `src/lib/db/migrations.ts` | `npm run typecheck` | DB tables created without error when app launches |
| 3️⃣ | Plant CRUD UI & tests | `PlantListScreen.tsx`, `PlantDetailScreen.tsx`, `plant.test.ts` | `npm test` (vitest) | All plant tests pass, UI renders list without crash |
| 4️⃣ | Schedule model & next‑date logic | `schedule.ts`, `date.ts`, `schedule.test.ts` | `npm test` | Schedule validation and `getNextOccurrence` tests pass |
| 5️⃣ | Notification scheduler integration | `scheduler.ts`, `notification.test.ts`, permission flow in `SettingsScreen.tsx` | `npm test` (mocked Expo) | Notifications are scheduled/cancelled correctly in tests |
| 6️⃣ | End‑to‑end daily overview & “Water Now” flow | `PlantCard.tsx`, `DailyOverviewScreen.tsx`, `notification.test.ts` (e2e) | `npx expo start --no-dev --minify` then `npm run build` | App builds, runs on simulator, due‑today list matches DB, “Water Now” updates schedule and reschedules notification |
| 7️⃣ | Full verification chain | All files | `npm run lint && npm run typecheck && npm test && expo export` | All commands exit with code 0, production bundle generated |

## 7. Strict Negative Constraints Matrix
| Category | NEVER (forbidden) | ALWAYS (correct pattern) |
| :--- | :--- | :--- |
| Type Safety | `any`, `as any`, `@ts-ignore` | Strict TypeScript, Zod inference |
| Stubs | `// TODO`, `/* implement later */`, empty functions | Fully implemented functions with error handling |
| Error Handling | Empty `catch {}` or `except:` blocks | Catch specific errors, rethrow or return typed error objects |
| Security | Storing secrets in source, exposing Expo push token | Load secrets from environment (Expo config), keep tokens client‑only |
| Scope Creep | Adding remote sync, multi‑user auth, background services | Limit to local SQLite & push notifications only |
| State Management | Global mutable vars without React context | Use React Context + `useReducer` for app‑wide state |
| Dependencies | Mixing CommonJS `require()` with ES modules | Use ES module `import` exclusively |
| UI | Hard‑coded strings for dates/times | Use `date-fns` or native Intl for formatting |
| Testing | Skipping async handling, using real timers | Use Vitest fake timers, mock Expo Notifications |

--- 

**End of Rulebook**. The autonomous coding agent must follow every directive, respect all negative constraints, and verify success with the commands listed in Phase 7.

## 8. Text that breaks careless tools

Tabs and Makefiles:

```make
build:
	npm ci
	npm run build && echo "done" > build.log
```

A table with symbols:

| Input | Expected | Note |
|---|---|---|
| `a < b && b > c` | `true` | keep `<`, `>` and `&` as they are |
| `"quotes"` and 'single' | unchanged | also `` ` `` backticks |
| 5 %, 10 €, ½ cup | unchanged | |

<rules priority="high">
  <rule id="1">Never drop an empty line.</rule>
  <rule id="2">Never change <b>tags</b> or &amp; entities.</rule>
</rules>

Languages people write in:

- हिन्दी: पौधों को पानी देने की याद दिलाने वाला ऐप, क्‍ष
- فارسی: می‌خواهم به گیاهانم آب بدهم
- 日本語: 植物の水やりを知らせるアプリ
- Русский: приложение для полива растений
- Combined signs: é, 𝕏, 👨‍🌾


Two empty lines above, four spaces in a row here:    end.

1. Check 1: open the plant list, change plant 1, close the app, open it again. The change is still there & the next reminder is right.
2. Check 2: open the plant list, change plant 2, close the app, open it again. The change is still there & the next reminder is right.
3. Check 3: open the plant list, change plant 3, close the app, open it again. The change is still there & the next reminder is right.
4. Check 4: open the plant list, change plant 4, close the app, open it again. The change is still there & the next reminder is right.
5. Check 5: open the plant list, change plant 5, close the app, open it again. The change is still there & the next reminder is right.
6. Check 6: open the plant list, change plant 6, close the app, open it again. The change is still there & the next reminder is right.
7. Check 7: open the plant list, change plant 7, close the app, open it again. The change is still there & the next reminder is right.
8. Check 8: open the plant list, change plant 8, close the app, open it again. The change is still there & the next reminder is right.
9. Check 9: open the plant list, change plant 9, close the app, open it again. The change is still there & the next reminder is right.
10. Check 10: open the plant list, change plant 10, close the app, open it again. The change is still there & the next reminder is right.
11. Check 11: open the plant list, change plant 11, close the app, open it again. The change is still there & the next reminder is right.
12. Check 12: open the plant list, change plant 12, close the app, open it again. The change is still there & the next reminder is right.
13. Check 13: open the plant list, change plant 13, close the app, open it again. The change is still there & the next reminder is right.
14. Check 14: open the plant list, change plant 14, close the app, open it again. The change is still there & the next reminder is right.
15. Check 15: open the plant list, change plant 15, close the app, open it again. The change is still there & the next reminder is right.
16. Check 16: open the plant list, change plant 16, close the app, open it again. The change is still there & the next reminder is right.
17. Check 17: open the plant list, change plant 17, close the app, open it again. The change is still there & the next reminder is right.

End of the prompt: ship it only when every check above has passed.
