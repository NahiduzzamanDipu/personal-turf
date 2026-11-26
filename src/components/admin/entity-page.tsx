import { ENTITIES } from "@/lib/entity-config";
import { EntityManager } from "./entity-manager";

/** Server wrapper so pages can render a CRUD screen with one line. */
export function EntityPage({ entity, description }: { entity: keyof typeof ENTITIES | string; description?: string }) {
  return <EntityManager def={ENTITIES[entity]} description={description} />;
}
