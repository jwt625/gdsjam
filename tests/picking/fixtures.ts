import { readGDSGeometry } from "../../src/lib/geometry/binaryReader";
import { GDSWriter } from "../geometry/gdsWriter";

/**
 * TOP
 *   tx1   -> MID at (1000, 0)
 *     mmi   -> LEAF at (0, 0)            (10 x 10 box)
 *     dots  -> LEAF AREF 1000 x 100, origin (100, 0), pitch 20 x 20
 *     @2    -> SUB at (0, 5000) (unnamed)
 *       core -> LEAF at (0, 0)
 *   lo1   -> MID at (0, 10000), rotated 90
 */
export function pickingFixture() {
	const gds = new GDSWriter().beginLibrary();
	gds.beginCell("LEAF").rect(1, 0, 0, 0, 10, 10).endCell();
	gds.beginCell("SUB").sref("LEAF", 0, 0, { name: "core" }).rect(2, 0, -5, -5, 20, 20).endCell();
	gds
		.beginCell("MID")
		.sref("LEAF", 0, 0, { name: "mmi" })
		.aref("LEAF", 1000, 100, [100, 0], [100 + 20 * 1000, 0], [100, 20 * 100], { name: "dots" })
		.sref("SUB", 0, 5000)
		.endCell();
	gds
		.beginCell("TOP")
		.sref("MID", 1000, 0, { name: "tx1" })
		.sref("MID", 0, 100000, { name: "lo1", angle: 90 })
		.endCell();
	const geometry = readGDSGeometry(gds.endLibrary().bytes());
	return { geometry, top: geometry.idByName.get("TOP") as number };
}
