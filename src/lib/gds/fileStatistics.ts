/** File statistics for a parsed GDSII document (shared by the legacy and geometry-store parse paths). */
import type { FileStatistics, GDSDocument } from "../../types/gds";

export function buildFileStatistics(
	document: GDSDocument,
	fileName: string,
	fileSizeBytes: number,
	parseTimeMs: number,
): FileStatistics {
	let totalPolygons = 0;
	let totalInstances = 0;
	const layerStats: FileStatistics["layerStats"] = new Map();

	for (const cell of document.cells.values()) {
		totalPolygons += cell.polygons.length;
		totalInstances += cell.instances.length;

		for (const polygon of cell.polygons) {
			const layerKey = `${polygon.layer}:${polygon.datatype}`;
			const existing = layerStats.get(layerKey);
			if (existing) {
				existing.polygonCount++;
			} else {
				layerStats.set(layerKey, {
					layer: polygon.layer,
					datatype: polygon.datatype,
					polygonCount: 1,
				});
			}
		}
	}

	// Bounding box is in database units, database unit is in meters:
	// (database units) * (database meters) / 1e-6 = micrometers
	const layoutWidth =
		((document.boundingBox.maxX - document.boundingBox.minX) * document.units.database) / 1e-6;
	const layoutHeight =
		((document.boundingBox.maxY - document.boundingBox.minY) * document.units.database) / 1e-6;

	return {
		fileName,
		fileSizeBytes,
		parseTimeMs,
		totalCells: document.cells.size,
		topCellCount: document.topCells.length,
		topCellNames: document.topCells,
		totalPolygons,
		totalInstances,
		layerStats,
		boundingBox: document.boundingBox,
		layoutWidth,
		layoutHeight,
	};
}
