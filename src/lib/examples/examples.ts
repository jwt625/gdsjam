/**
 * Example GDS files for the front page
 *
 * Files are hosted on Hugging Face for better CORS support and CDN performance.
 * See EXAMPLES_README.md for attribution and license information.
 */

import type { Example } from "./types";

/**
 * Base URL for the examples dataset on Hugging Face
 */
export const EXAMPLES_BASE_URL = "https://huggingface.co/datasets/jwt625/gdsii/resolve/main";

/**
 * Base URL for preview images (served from public folder)
 */
export const PREVIEWS_BASE_URL = "/previews";

/**
 * Curated list of example GDS files
 */
export const EXAMPLES: Example[] = [
	// ============================================
	// PHOTONICS EXAMPLES (from gdsfactory/ubc)
	// ============================================
	{
		id: "grating-coupler",
		name: "Grating Coupler TE",
		description: "Fiber-to-chip grating coupler (115KB)",
		category: "photonics",
		source: "gdsfactory",
		attribution: "UBC PDK / gdsfactory",
		sourceUrl: "https://github.com/gdsfactory/ubc",
		license: "MIT",
		url: "https://raw.githubusercontent.com/gdsfactory/ubc/main/ubcpdk/gds/EBeam/ebeam_gc_te1550.gds",
		fileSizeMB: 0.115,
		isCompressed: false,
		folder: "photonics/gdsfactory",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/grating-coupler.png`,
	},

	{
		id: "y-splitter",
		name: "Y-Branch Splitter",
		description: "Photonic 1x2 Y-branch splitter",
		category: "photonics",
		source: "gdsfactory",
		attribution: "UBC PDK / gdsfactory",
		sourceUrl: "https://github.com/gdsfactory/ubc",
		license: "MIT",
		url: "https://raw.githubusercontent.com/gdsfactory/ubc/main/ubcpdk/gds/EBeam/ebeam_y_1550.gds",
		fileSizeMB: 0.012,
		isCompressed: false,
		folder: "photonics/gdsfactory",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/y-splitter.png`,
	},

	{
		id: "pic-example-20251213",
		name: "PIC Example",
		description: "Photonic Integrated Circuit example",
		category: "photonics",
		source: "other",
		attribution: "Wentao Jiang",
		sourceUrl: "https://huggingface.co/datasets/jwt625/gdsii",
		license: "MIT",
		url: `${EXAMPLES_BASE_URL}/PIC_example_20251213.gds`,
		fileSizeMB: 0.5,
		isCompressed: false,
		folder: "photonics/gdsfactory",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/PIC_example_20251213.png`,
	},

	{
		id: "pic-component-showcase",
		name: "PIC Component Showcase",
		description: "Photonic component library showcase",
		category: "photonics",
		source: "other",
		attribution: "Wentao Jiang",
		sourceUrl: "https://huggingface.co/datasets/jwt625/gdsii",
		license: "MIT",
		url: `${EXAMPLES_BASE_URL}/pic_component_showcase.gds`,
		fileSizeMB: 0.5,
		isCompressed: false,
		folder: "photonics/gdsfactory",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/PIC_component_showcase_20251214.png`,
	},

	{
		id: "akazawa2026-ingaasp-si-mesh",
		name: "4 x 4 silicon programmable circuit with InGaAsP membrane phase shifters (reconstruction)",
		description:
			"Silicon 4 x 4 programmable circuit: 44 InGaAsP phase shifters, 28 directional couplers, 68 pads",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Akazawa et al., arXiv 2609.24611 (2026), microscope picture Fig. 3(a)",
		details:
			'Hierarchical gdsfactory reconstruction from the microscope picture of the circuit (Fig. 3(a)), the close-up of one phase-shifter end (Fig. 2(a)), the electron micrograph of the cross-section (Fig. 2(b)) and the values stated in T. Akazawa et al., "Ultralow-power, high-speed programmable Si photonic circuits with InGaAsP membrane", arXiv:2609.24611 (2026), arXiv nonexclusive license. Drawn: an input layer of four interferometers (8 phase shifters), a Clements mesh of six (24) and four more interferometers on the outer modes 1 and 4 (12), together 44 phase shifters with 28 directional couplers, 24 filter couplers, 14 edge couplers and 68 pads with their leads; 97 cells, 397 components, 436 connections. Stated: phase-shifter length 600 um, guides from a 300 mm silicon-on-insulator wafer. Scale: 1.324 um/px (1.314-1.328) from the stated phase-shifter length, taken as that of the electrodes, and the 127 um pitch of the edge guides; the printed 500 um bar reads 1.314. The lower part of the picture sits up to about 6 px (8 um) to the left of the upper part; the layout is drawn without this step. Measured on the pictures: positions, 20 um bends, electrodes, leads, pads and the outlines of silicon, membrane and contacts. Estimated or assumed: guide width (0.52 um), taper tips, coupler gaps (0.2 um). Listed but not drawn: the dummy fill between the guides, not resolved on the picture, and the thin contact layers on the membrane. The picture shows one circuit of a larger chip, so no die size is given',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=akazawa2026-ingaasp-si-mesh",
		license:
			"derived reconstruction, educational use; source figures under the arXiv nonexclusive license",
		url: `${EXAMPLES_BASE_URL}/akazawa2026-ingaasp-si-mesh_layout_20261217.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/akazawa2026-ingaasp-si-mesh_layout_20261217.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/akazawa2026-ingaasp-si-mesh_layout_20261217.lyp`,
		fileSizeMB: 0.22,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/akazawa2026-ingaasp-si-mesh.png`,
	},

	{
		id: "ashtiani2022-si-photonic-dnn",
		name: "Silicon photonic deep neural network (reconstruction)",
		description:
			"5 x 6 pixel image classifier: nine neurons, 66 attenuators, 66 photodetectors, seven ring modulators",
		category: "photonics",
		source: "other",
		attribution: "Reconstructed from the die picture, Ashtiani et al., Nature 2022, Fig. 3",
		details:
			'Hierarchical gdsfactory reconstruction from the die picture, its close-ups (Fig. 3) and the device figures (Fig. 2) of Ashtiani et al. 2022: 5 x 6 grating-coupler image array, 48 guides balanced with 2 junctions and 5 crossings each, nine neurons with 66 attenuators and 66 germanium photodetectors, seven ring modulators, the calibration array with 30 photodetectors, the supply coupler with its tree of seven Y-junctions (one of the eight ends open, as in Fig. 3(a)), 132 pads with their leads and ground frames, dummy metal tiles and the lettering. Ring names R1 to R7 as in Fig. 3(a). Inferred where metal covers the guides: the course of the supply tree, parts of the guides between the rings and the hidden and output layers, and which of rings R1 to R4 joins which of the four guides seen beside the hidden neurons; also the tap and detector of the supply monitor, visible but not mentioned in the paper. The ring contacts are shorter than in the close-up because the heater leads seen on the die cross them. Assumed: ring gap, grating period, junction and crossing details, the centre contact of the detectors as cathode, doping sides, contact cuts and vias. In the upper left part of the picture metal edges are blurred and leads may be off by 5 um. Not drawn: marks under pads and leads and single small dummy tiles, not resolved on the picture; the ground metal in the upper left corner is partly hidden by glare. Source: F. Ashtiani, A. J. Geers and F. Aflatouni, "An on-chip photonic deep neural network for image classification", Nature (2022), doi:10.1038/s41586-022-04714-0. Layout: 844 cells, 1385 components, 1591 connections. Platform: Advanced Micro Foundry 180 nm silicon-on-insulator process, 220 nm silicon with 90 nm slab, 500 nm wide guides, 2 um buried oxide, germanium photodetectors, two metal layers. Scale: 2.5 um/px. The die picture was taken at a slight angle; it is mapped to chip um first, at 2.5 um per px. The map is fitted to the pad rows, the attenuator ends and the die edges; a row distance not used in the fit gives 2.494. Range 2.475-2.525. The close-ups have their own scale: 1.004 um per px (image array) and 0.637 um per px (calibration array). Die: Stated 3 x 3.1 mm (Fig. 3(h)); the cut edges of the picture are drawn at that size',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=ashtiani2022-si-photonic-dnn",
		license: "derived reconstruction, educational use; source figures CC BY 4.0",
		url: `${EXAMPLES_BASE_URL}/ashtiani2022-si-photonic-dnn_layout_20261221.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/ashtiani2022-si-photonic-dnn_layout_20261221.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/ashtiani2022-si-photonic-dnn_layout_20261221.lyp`,
		fileSizeMB: 1.48,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/ashtiani2022-si-photonic-dnn.png`,
	},

	{
		id: "catalalahoz2026-bto-fppga",
		name: "Barium titanate field-programmable photonic gate array with 58 unit cells (reconstruction)",
		description:
			"Barium titanate programmable photonic mesh: 58 unit cells, 116 phase shifters, 34 optical ports",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Catala-Lahoz et al., Nat. Photon. 2026, microscope image Fig. 1(e) (CC BY-NC-ND)",
		details:
			"Hierarchical gdsfactory reconstruction from the microscope image of the mesh (Fig. 1(e)), the close-up of one unit cell (Fig. 1(d)), the packaged-chip photograph (Fig. 1(c)) and the values stated in Catala-Lahoz et al., Nature Photonics (2026), doi:10.1038/s41566-026-01934-y (CC BY-NC-ND), read from the preprint arXiv:2601.07456. Drawn: 58 programmable unit cells in nine columns, each a balanced interferometer of two 50:50 multimode couplers with a barium titanate phase shifter 350 um long on each arm (116 in all), the guides between the cells and 34 optical ports, 116 drive leads, 26 bond pads, nine ground strips, 27 test couplers and the dummy fill; cell and port numbers as in Fig. S3 and Fig. 4(b) of the paper. Measured on the pictures: positions of cells, guides, leads, pads, ground strips, test couplers and dummy fill, and the electrode, lead and pad sizes. Scale: no scale bar; 3.77 um/px (3.73-3.82) from the stated phase-shifter length, the stated 10 mm footprint between the two sawn edges and the bond-pad pitch against the fibre array (standard 127 um fibre pitch assumed). Estimated: coupler width, bend radii, grating details and the width of the broad guide section inside each barium titanate window. Assumed: the order of the metal levels, contact openings and coupler access guides. Not drawn: the grating couplers of the 34 ports, the bond pads of 90 leads, the far ends of the ground strips and the rest of the test structures, which lie outside the image (listed in the netlist and the layout-vs-schematic manifest), and the silicon taper at the two ends of each barium titanate section, whose widths the paper does not give. The layout covers the mesh between the left and right die edges; the die runs on above and below the image, so no die size is given",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=catalalahoz2026-bto-fppga",
		license:
			"derived reconstruction, educational use; source figure from Catala-Lahoz et al. 2026 (Nature Photonics, CC BY-NC-ND; preprint under the arXiv non-exclusive license to distribute 1.0)",
		url: `${EXAMPLES_BASE_URL}/catalalahoz2026-bto-fppga_layout_20261215.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/catalalahoz2026-bto-fppga_layout_20261215.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/catalalahoz2026-bto-fppga_layout_20261215.lyp`,
		fileSizeMB: 0.75,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/catalalahoz2026-bto-fppga.png`,
	},

	{
		id: "catalalahoz2026a-si-nonuniform-mesh",
		name: "Non-uniform programmable waveguide mesh on silicon (reconstruction)",
		description: "21 interferometers in five columns, 42 phase shifters, 28 edge couplers, 44 pads",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from the mask layout, Catala-Lahoz and Capmany, arXiv 2025, Fig. 12",
		details:
			'Hierarchical gdsfactory reconstruction from the printed mask layout (Fig. 12), the die photograph (Fig. 3(b)), the close-up of two phase shifters (Fig. 3(c)) and the numbered mesh (Fig. 3(a)): 21 interferometers in five columns, 42 phase shifters, 28 edge couplers (24 to the mesh, as stated, and two alignment loops) and 44 pads. All guides, leads and return buses are followed on the figures. Each phase shifter has a pad of its own; the other ends share two return buses on the lower metal. The round trips of the regular cells and of the cells of four interferometers, which are not adjusted, agree with the stated 5.4 and 4.86 mm within 0.7 %. Assumed or estimated, because the source does not show them: the inside of the edge couplers (drawn as a straight inverse taper), the width of the multimode couplers, the number and spacing of the lines in the two spirals (set by the stated round trips of 4.5 and 6 mm), and the size of the dummy squares. The photograph shows dummy squares only in the middle of the die; outside it they are inferred, continued on the same grid with the clearances measured inside it. The small box printed at the facet of every edge coupler is drawn as an outline, its meaning is not stated. The bar that closes the first return bus at the bottom is drawn as in Fig. 12 and Fig. 3(b) as printed; the image file of the photograph shown here lacks it. The left end of the die is cut off in the figure. Source: C. Catala-Lahoz and J. Capmany, "Non-uniform programmable photonic waveguide meshes", arXiv:2502.19080 (2025). Layout: 195 cells, 384 components, 450 connections. Platform: Silicon-on-insulator (Advanced Micro Foundry), 500 x 220 nm waveguides, TiN heaters over suspended guides, two metal levels. Scale: 1.9349 um/px. From the pitch of the edge couplers (127 um assumed), the pitch of the pads (200 um assumed) and the stated chip height of 2.8 mm, which agree within 0.1 %; range 1.930-1.940. The 3.9 mm arrow of Fig. 3(b) is 5 % off this scale and its 90 um bar 3.6 times off; neither is used, and neither they nor the stated chip length of 4.3 mm can be reconciled with this scale. The round trips of the regular cells come out 0.7 % above the stated 5.4 mm. Die: Printed frame up to the left edge of Fig. 12, where the figure cuts it off; the paper states a chip of 2.8 x 4.3 mm (p.10)',
		sourceUrl: "https://arxiv.org/abs/2502.19080",
		license: "derived reconstruction, educational use; source figures CC BY-NC-ND 4.0",
		url: `${EXAMPLES_BASE_URL}/catalalahoz2026a-si-nonuniform-mesh_layout_20261222.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/catalalahoz2026a-si-nonuniform-mesh_layout_20261222.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/catalalahoz2026a-si-nonuniform-mesh_layout_20261222.lyp`,
		fileSizeMB: 0.65,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/catalalahoz2026a-si-nonuniform-mesh.png`,
	},

	{
		id: "chen2011a-sin-awg-40ch-rx",
		name: "SiN AWG and Ge photodetector 40-channel receiver on silicon (reconstruction)",
		description:
			"Monolithic 40-channel receiver: SiN AWG of 154 arms, germanium waveguide photodetectors on silicon",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Chen et al., IEEE Photon. Technol. Lett. 2011, Fig. 1 (figure (C) IEEE)",
		details:
			'Hierarchical gdsfactory reconstruction from the chip photograph (Fig. 1(b)), the layout drawing (Fig. 1(a)) and the design values stated in L. Chen, C. R. Doerr, L. Buhl, Y. Baeyens, R. A. Aroca, "Monolithically Integrated 40-Wavelength Demultiplexer and Photodetector Array on Silicon", IEEE Photonics Technology Letters 23(13), 869-871 (2011), doi:10.1109/LPT.2011.2141128 (source figure (C) 2011 IEEE). AWG: arrayed waveguide grating; SiN: silicon nitride. Stated: 40 channels at 200 GHz spacing (1503.9 to 1564.5 nm), grating order 15, 154 grating arms; SiN guides (index about 2.0) over silicon-on-insulator; SiN multimode output guides transitioned to silicon guides beneath the SiN; germanium-on-silicon waveguide photodetectors sharing a common bias pad and connected ground pads with built-in capacitors; cantilever spot-size converter to a cleaved single-mode fiber; die approximately 5 x 6.5 mm; 200 mm wafer, CMOS-compatible processes. Drawn: spot-size converter and input loop, the two star couplers, all 154 grating arms at a constant length step, the 40 SiN output guides through the bend band to the SiN-to-silicon transitions, the 40 silicon fan guides to the germanium photodetectors, the 41 pad columns with signal pads, leads and the ground comb, the bias pad and the bias field to every photodetector, metal lines and trenches; 299 cells, 412 components, 596 connections. Measured on the photograph: the pad columns (108.6 um pitch) and pad rows, the photodetector dots, the silicon fan arcs (804 um radius), the output band arcs (828 um radius), the transition line, the star slabs, the edges of the grating-arm region, the input guide and loop (198 um radius), the spot-size converter strip and facet pit, metal lines and trenches. Inferred from the layout drawing: the bias field from the bias pad to every photodetector. Scale: no scale bar; 6.70 um/px (6.63-6.76) from the stated die size over the die outline on the photograph; built die 6.57 x 4.96 mm. Assumed (not stated, not resolved): guide widths (SiN 1.0 um, output guides 2.0 um, silicon 0.5 um), arm corners, the turns from the output star into the bend band (radius rising with channel number, as the paper states; 100 to 300 um assumed), transition and photodetector geometry, the bias field layer and its vias; the arm length step follows the measured arm region, the true step is not resolved. Not drawn: the built-in capacitors (stated, not resolved). The paper states 40 channels and the drawing shows 40 pad columns, but the photograph shows 41: the east column is drawn as a 41st detector cell of assumed purpose (a test or reference detector), outside the 40 channels, its guide not drawn. Not excluded: guides under columns 2-41 with the west column unguided',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=chen2011a-sin-awg-40ch-rx",
		license: "derived reconstruction, educational use; source figure (C) 2011 IEEE",
		url: `${EXAMPLES_BASE_URL}/chen2011a-sin-awg-40ch-rx_layout_20261220.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/chen2011a-sin-awg-40ch-rx_layout_20261220.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/chen2011a-sin-awg-40ch-rx_layout_20261220.lyp`,
		fileSizeMB: 3.5,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/chen2011a-sin-awg-40ch-rx.png`,
	},

	{
		id: "chen2012a-si-8x8-switch",
		name: "8 x 8 broadband silicon switch-and-select optical switch (reconstruction)",
		description:
			"Silicon 8 x 8 switch-and-select switch: 112 MZI cells, 784 waveguide crossings, 224 heaters",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Chen and Chen, Opt. Express 2012 (source figure (C) OSA, open access)",
		details:
			"Hierarchical gdsfactory reconstruction from the chip photograph (Fig. 2a), the close-ups of a 1x8 unit, a switch cell, the crossover network and two waveguide joints (Fig. 2b-f) and the design values stated in Chen and Chen, Optics Express 20(17), 18977-18985 (2012), doi:10.1364/OE.20.018977 (source figure (C) 2012 Optical Society of America, Optics Express open access). 112 Mach-Zehnder interferometer (MZI) switch cells in sixteen 1x8 and 8x1 units, a crossover network of 6 um ridges at 80 um pitch with 784 crossings (0 to 49 per path) and 256 ridge-to-narrow transitions, all 64 paths connected; 224 heaters with their leads, bus fan-outs and probe pads on two shared ground pads. Measured on the photograph: unit, joint and pad positions, heater-lead, pad-lead and ground-route widths and the bus pitch; scale from the 80 um network pitch (the photograph has no scale bar). Assumed (not stated): coupler gap, narrow-waveguide width, inverse-taper tip, bundle-wire width and the metal stack. Not drawn: the bright film over both unit arrays and the bright strip along the left facet, which the paper does not name",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=chen2012a-si-8x8-switch",
		license:
			"derived reconstruction, educational use; source figure (C) 2012 Optical Society of America (Optics Express, open access)",
		url: `${EXAMPLES_BASE_URL}/chen2012a-si-8x8-switch_layout_20261213.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/chen2012a-si-8x8-switch_layout_20261213.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/chen2012a-si-8x8-switch_layout_20261213.lyp`,
		fileSizeMB: 0.85,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/chen2012a-si-8x8-switch.png`,
	},

	{
		id: "chen2015a-si-bidir-awg-pdm-demux",
		name: "Silicon bidirectional AWG with polarization diversity circuit (reconstruction)",
		description:
			"18-channel polarization and wavelength demultiplexer: 40-arm bidirectional AWG, polarization splitter, rotator, 20 grating couplers",
		category: "photonics",
		source: "other",
		attribution: "Reconstructed from the micrograph, Chen et al., Opt. Express 2015, Fig. 8",
		details:
			'Hierarchical gdsfactory reconstruction from the micrograph (Fig. 8, overview and close-up of the polarization circuit) and the dimensions stated in Chen et al. 2015: TE and TM grating couplers, polarization combiner and splitter (bent directional couplers), cut-corner polarization rotator, two free-propagation regions, 40 arrayed waveguides with a constant length step, and nine output guides with grating couplers on each side; every guide traced end to end. The paper does not state the number of arms; 40 were counted on the micrograph (its schematic drawing shows 39). Outputs are numbered by channel, 1 (shortest wavelength) next to the grating. Estimated: the period of the TE gratings and the port tapers of the free-propagation regions. Assumed: the grating duty cycles, which long edge of the rotator is cut, and the 530 to 500 nm tapers of the splitter. The two free-propagation regions touch at the symmetry axis, as pictured. Every feature of the chip on the micrograph is drawn; dust and the lettering of the figure are not. Source: S. Chen, Y. Shi, S. He and D. Dai, "Compact monolithically-integrated hybrid (de)multiplexer based on silicon-on-insulator nanowires for PDM-WDM systems", Opt. Express 23(10), 12840-12849 (2015), doi:10.1364/OE.23.012840. Layout: 81 cells, 95 components, 130 connections. Platform: 220 nm silicon-on-insulator, 500 nm wide guides, one full etch and one 70 nm shallow etch (grating couplers, cut corner of the polarization rotator); passive, no metal. Scale: 1.07 um/px. From the stated 19.64 um length step of the arrayed waveguides over the step fitted on the 40 pictured arms (1.071 um/px); the stated 190 um width of the grating (1.07-1.09) and the pitches of arms, output couplers, output guides and alignment marks, read as round numbers, agree; range 1.055-1.075. The micrograph is squeezed across by 2.3 percent, which is undone first. The hand-drawn 100 um bars of the figure do not agree with each other and are not used. Die: Extent of the micrograph, not a die outline (none is visible)',
		sourceUrl:
			"https://outside5sigma.com/photonics-atlas/chips?id=chen2015a-si-bidir-awg-pdm-demux",
		license: "derived reconstruction, educational use; source figure (C) 2015 OSA",
		url: `${EXAMPLES_BASE_URL}/chen2015a-si-bidir-awg-pdm-demux_layout_20261221.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/chen2015a-si-bidir-awg-pdm-demux_layout_20261221.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/chen2015a-si-bidir-awg-pdm-demux_layout_20261221.lyp`,
		fileSizeMB: 0.52,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/chen2015a-si-bidir-awg-pdm-demux.png`,
	},

	{
		id: "ding2017-inp-4x4-mzi-soa-switch",
		name: "InGaAsP/InP 4 x 4 dilated Benes hybrid MZI-SOA switch (reconstruction)",
		description: "InP 4 x 4 dilated Benes switch: 16 MZIs, 32 SOAs, folded shuffle, one-edge ports",
		category: "photonics",
		source: "other",
		attribution: "Reconstructed from Ding et al., IEEE JSTQE 2018, Fig. 3 (figure (C) IEEE)",
		details:
			'Hierarchical gdsfactory reconstruction from the die photograph (Fig. 3(b)), the layout drawing (Fig. 3(a)) and the design values stated in M. Ding, A. Wonfor, Q. Cheng, R. V. Penty, I. H. White, "Hybrid MZI-SOA InGaAs/InP Photonic Integrated Switches", IEEE Journal of Selected Topics in Quantum Electronics 24(1), 3600108 (2018), doi:10.1109/JSTQE.2017.2759278 (source figure (C) 2017 IEEE); made in an open-access generic InGaAsP/InP foundry (EU FP7 PARADIGM multi-project wafer). MZI: Mach-Zehnder interferometer; SOA: semiconductor optical amplifier; MMI: multimode interference coupler; QCSE: quantum-confined Stark effect. Drawn: four 2 x 2 dilated blocks of four MZI switches each (16 MZIs: 2 x 2 MMI couplers, QCSE phase modulators on both arms) with an SOA on each MZI output (32 SOAs, with strong-to-weak transitions to the deep-etched guides); 64 round pads, one at each end of each arm electrode (terminations omitted, as stated), with their leads; 32 L-shaped SOA pads; the in-block crossings and the folded shuffle network with its eight crossings; every path from the west facet back to the west facet; 263 cells, 446 components, 480 connections. Stated: 4 x 6 mm sector, folded so that the 4 inputs and 4 outputs share one edge; modulators 1000 um long, or 900 um where needed to fit; SOAs 230 um after each MZI and 250 um at the shuffle. Measured on the photograph: pads, leads, L pads, SOA transitions, lanes, crossings, shuffle routes and corner radii. Scale: no scale bar; 3.448 um/px (3.44-3.49) from the 6 mm arrow over the die outline; the stated 1000 and 900 um modulator lengths agree; the printed panel reads squeezed vertically and is stretched to the stated 4 mm, so the vertical scale is right to about +-4 percent. Estimated: arm pitch, electrode and lead widths, and 4 of the 16 shuffle positions, hidden under an annotation line or merged with a neighboring guide. Assumed (not stated): guide width (2 um), MMI size, crossing shape, SOA contact strips, pad-opening insets and contact windows, facet stubs. Not drawn: two illegible die marks (listed in the layout-vs-schematic manifest) and the common substrate contact, which is neither stated nor seen',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=ding2017-inp-4x4-mzi-soa-switch",
		license: "derived reconstruction, educational use; source figure (C) 2017 IEEE",
		url: `${EXAMPLES_BASE_URL}/ding2017-inp-4x4-mzi-soa-switch_layout_20261218.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/ding2017-inp-4x4-mzi-soa-switch_layout_20261218.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/ding2017-inp-4x4-mzi-soa-switch_layout_20261218.lyp`,
		fileSizeMB: 0.66,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/ding2017-inp-4x4-mzi-soa-switch.png`,
	},

	{
		id: "doerr2009-si-coherent-rx",
		name: "Silicon polarization- and phase-diversity coherent receiver (reconstruction)",
		description:
			"Coherent receiver: two grating couplers, two phase shifters, four couplers, eight germanium photodiodes",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Doerr et al., J. Lightwave Technol. 2010, Fig. 5 (figure (C) IEEE)",
		details:
			'Hierarchical gdsfactory reconstruction from the chip photograph (Fig. 5), the layout drawing (Fig. 1), the coupler and photodiode close-ups (Figs. 2 and 3), the waveguide drawing of the operating principle (Fig. 4) and the values stated in Doerr et al. 2010: two two-dimensional grating couplers, eight equal guides with two crossings, two thermo-optic phase shifters, four 2 x 2 multimode couplers, four pairs of germanium photodiodes in series, six bias capacitors and 18 pads. Metal, heaters and guide positions are measured on the photograph, as is the width of the wide guides near the grating couplers; other guide widths, coupler tapers and bend shapes on Fig. 4; grating hole size, vias and the plain crossings are assumed. The contact plan inside the photodiodes is assumed: one p contact per diode is drawn, on its outer side, while the cross-section in Fig. 3(a) has p+ silicon on both sides of the germanium; the second side is hidden under the upper metal. Doped areas of the photodiodes are not drawn. Source: C. R. Doerr, P. J. Winzer, Y.-K. Chen, S. Chandrasekhar, M. S. Rasras, L. Chen, T.-Y. Liow, K.-W. Ang and G.-Q. Lo, "Monolithic Polarization and Phase Diversity Coherent Receiver in Silicon", J. Lightwave Technol. 28(4), 520-525 (2010), doi:10.1109/JLT.2009.2028656. Layout: 37 cells, 84 components, 100 connections. Platform: Silicon-on-insulator, 220 nm silicon strips between about 2 um upper and 2.0 um lower oxide, 500 nm germanium photodiodes grown on the silicon, two aluminum levels, thin-metal heaters. Scale: 3.625 um/px. No scale bar. From the 127 um pitch of the two grating couplers (3.632 um/px) and the 3.6 mm chip width (3.618 um/px); range 3.60-3.65. The 100 um photodiode length gives 3.65. The stated 1.6 mm height gives 3.76 on the chip face and is not used. Die: As drawn: the chip face inside the dark border of the photograph (995.1 x 425.6 px) at 3.625 um/px. Stated as 3.6 mm x 1.6 mm; the outer edge of the dark border measures 3.66 x 1.59 mm',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=doerr2009-si-coherent-rx",
		license: "derived reconstruction, educational use; source figure (C) 2010 IEEE",
		url: `${EXAMPLES_BASE_URL}/doerr2009-si-coherent-rx_layout_20261220.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/doerr2009-si-coherent-rx_layout_20261220.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/doerr2009-si-coherent-rx_layout_20261220.lyp`,
		fileSizeMB: 0.08,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/doerr2009-si-coherent-rx.png`,
	},

	{
		id: "doerr2011b-si-mcf-diversity-rx",
		name: "Silicon seven-core fiber, two-wavelength, polarization-diversity receiver (reconstruction)",
		description:
			"Silicon seven-core fiber receiver: 7 polarization-diversity gratings, 14 MZI demultiplexers, 14 germanium photodiodes",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Doerr and Taunay, IEEE Photon. Technol. Lett. 2011, Figs. 3-4 (figure (C) IEEE)",
		details:
			'Hierarchical gdsfactory reconstruction from the die photograph (Fig. 4), the waveguide layout drawing (Fig. 3) and the design values stated in C. R. Doerr, T. F. Taunay, "Silicon Photonics Core-, Wavelength-, and Polarization-Diversity Receiver", IEEE Photonics Technology Letters 23(9), 597-599 (2011), doi:10.1109/LPT.2011.2118748 (source figures (C) 2011 IEEE); chip fabricated by the Institute of Microelectronics. MZI: Mach-Zehnder interferometer; MMI: multimode interference coupler; GSG: ground-signal-ground. Drawn: 7 polarization-diversity 1-D grating couplers, one per fiber core, each feeding a TE (left) and a TM (right) two-channel MZI demultiplexer with a thermo-optic heater, 14 demultiplexers in all, and 14 germanium photodiodes, each fed TE light from the left and TM light from the right; every path connected from grating to the GSG pads; 45 pads (29 GSG, 14 heater, 2 photodiode bias), the heater leads and return bars, and the bias-tee capacitor (upper-metal bar over the bias plate); 130 cells, 227 components, 274 connections. Stated: chip size 4.0 x 1.5 mm, 220 nm silicon, 15 grating grooves at 770 nm pitch, guides 11 um wide with a 1.4 um gap at the gratings, 1.3 um elsewhere and 0.6 um at the MMI couplers, channels 1491 and 1511 nm, photodiodes 8 x 21 um, GSG pads at 125 um pitch. Measured on the photograph: pads, leads, bars, capacitor, demultiplexer rows, fans and output lanes; on the layout drawing: arm shapes, coupler lengths, grating positions, groove duty and photodiode tapers. Traced: the heater returns and the photodiode bias share one net through the two corner pads. Scale: no scale bar; 4.028 um/px (4.01-4.05) from the stated 125 um pad pitch; the 4.0 mm arrow of Fig. 3 agrees (3.99-4.09); the photograph outline reads 4.09 x 1.54 mm, 2.3-2.7 percent over the stated chip size. Estimated: the lower-arm offsets, set from the stated 20 nm channel spacing (drawn path differences 14.96 um TE, 13.59 um TM). Assumed (not stated): MMI widths (6 um), heater width (8 um), pad openings, vias, photodiode silicon body and contacts. Not drawn: the text on the die, not legible at 4 um/px (listed in the layout-vs-schematic manifest), and a bright spot beyond each photodiode end whose identity is not resolved',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=doerr2011b-si-mcf-diversity-rx",
		license: "derived reconstruction, educational use; source figures (C) 2011 IEEE",
		url: `${EXAMPLES_BASE_URL}/doerr2011b-si-mcf-diversity-rx_layout_20261218.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/doerr2011b-si-mcf-diversity-rx_layout_20261218.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/doerr2011b-si-mcf-diversity-rx_layout_20261218.lyp`,
		fileSizeMB: 0.48,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/doerr2011b-si-mcf-diversity-rx.png`,
	},

	{
		id: "doerr2015-si-dqpsk-rx",
		name: "Silicon dual-polarization DQPSK receiver (reconstruction)",
		description:
			"Dual-polarization DQPSK receiver: 2 delay interferometers, 8 germanium photodiodes, 14 heaters",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Doerr, Front. Phys. 2015 (CC BY); chip: Doerr and Chen, ECOC 2010",
		details:
			"Hierarchical gdsfactory reconstruction from the chip photograph (Fig. 18, lower panel) in Doerr, Frontiers in Physics 3:37 (2015), doi:10.3389/fphy.2015.00037 (CC BY 4.0), and the block diagram, layout plot and values stated in the paper that first reported the chip, Doerr and Chen, ECOC 2010, doi:10.1109/ECOC.2010.5621418. DQPSK: differential quadrature phase-shift keying. Drawn: one 2-D grating coupler whose four arms are combined in pairs, a polarization controller of four 2 x 2 couplers and four phase-shifter pairs, two delay interferometers with 2 x 4 couplers as 90 degree hybrids, eight germanium photodiodes in four series pairs, 14 heaters, 32 pads with their leads, and the capacitor plates; 57 cells, 142 components, 148 connections. Stated: chip size 4.2 x 2.0 mm, 220 nm silicon on 2 um oxide, photodiodes 8 x 35 um. Measured on the photograph: waveguides, bends, couplers, heaters, pads and leads in the upper half; the lower half is drawn as its mirror image, so the photodiode pads there lie up to 2 px (3.5 um) off. Scale: no scale bar; 1.75 um/px (1.73-1.76) from the stated chip size; the 4.2 mm arrow of the review figure would give 1.66. Assumed: waveguide width (0.5 um; the stated 10.7 GHz free spectral range suggests a wider delay guide), grating lattice, polarization clean-up filter gap, crossing, vias and photodiode contacts. Inferred: bias and ground roles of the photodiode pads, from the pad order and the published bias pad label. Not drawn: a waveguide corner of the neighbouring die at the top edge of the photograph (listed in the layout-vs-schematic manifest) and debris",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=doerr2015-si-dqpsk-rx",
		license: "derived reconstruction, educational use; source figure CC BY 4.0",
		url: `${EXAMPLES_BASE_URL}/doerr2015-si-dqpsk-rx_layout_20261216.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/doerr2015-si-dqpsk-rx_layout_20261216.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/doerr2015-si-dqpsk-rx_layout_20261216.lyp`,
		fileSizeMB: 0.16,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/doerr2015-si-dqpsk-rx.png`,
	},

	{
		id: "fandino2016-inp-mwp-filter",
		name: "Monolithic InP microwave photonic filter (reconstruction)",
		description:
			"Monolithic InP microwave photonic filter: 2 tunable lasers, MZM, 4-ring RAMZI filter, 4 photodiodes",
		category: "photonics",
		source: "other",
		attribution: "Reconstructed from Fandino et al., Nat. Photon. 2016, die photograph Fig. 1(d)",
		details:
			"Hierarchical gdsfactory reconstruction from the die photograph (Fig. 1(d), 6 x 4 mm2 die) and the design values stated in Fandino et al., Nature Photonics (2016), doi:10.1038/nphoton.2016.233, read from the arXiv copy 1612.06999 (no license printed there). Stated and drawn: two tunable DBR lasers, a dual-drive MZM, a phase modulator, a 4th-order Chebyshev type II ring-assisted MZI filter with four equal rings (20 GHz FSR) and six heaters, a 3 dB coupler, a 2 x 3 MZI and four photodiodes, on 1.5 um deep-etched InP waveguides with 150 um bends. Measured on the photograph or estimated: waveguide routing, MMI, ring coupler, laser, heater, photodiode and pad positions, leads, RF lines and text. Scale: no scale bar; 7.81 um/px (7.74-7.83) from the stated die size, whose right and bottom edges are photo cuts. Assumed or estimated: MMI and ring-coupler widths, heater strips and contacts, the run positions of the four-guide bundles along the north and south edges, and the RF pad order of the MZM arms. Not drawn: the spot-size converters at both facets (plan view not resolved), the substrate return and a few metal features whose identity is not resolved (strips between laser sections, an MZM gold segment, lead dots); they are listed in the netlist and the layout-vs-schematic manifest",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=fandino2016-inp-mwp-filter",
		license: "derived reconstruction, educational use",
		url: `${EXAMPLES_BASE_URL}/fandino2016-inp-mwp-filter_layout_20261213.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/fandino2016-inp-mwp-filter_layout_20261213.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/fandino2016-inp-mwp-filter_layout_20261213.lyp`,
		fileSizeMB: 0.94,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/fandino2016-inp-mwp-filter.png`,
	},

	{
		id: "fu2023-sin-thin-clos-awgr-32x32",
		name: "Five-layer silicon nitride 32 x 32 wavelength router (reconstruction)",
		description: "Four 16 x 16 AWG routers, 128 port guides, 250 couplers on five layers",
		category: "photonics",
		source: "other",
		attribution: "Reconstructed from the chip photograph, Fu et al., Opt. Express 2023, Fig. 6",
		details:
			'Hierarchical gdsfactory reconstruction from the chip photograph (Fig. 6), the layout drawing (Fig. 2(b)) and the dimensions stated in Fu et al. 2023: four 16 x 16 wavelength routers on the bottom layer, 64 input and 64 output guides, the crossing fields on layers 1 and 5, 250 tri-layer vertical couplers, a single 16 x 16 router and the test guides. Every guide is followed from the picture edge to its router port; inside the crossing fields it is followed by the connection rule of the paper and the order of the guides. Measured: 37 arms per router (range 35-38, 36 or 37 most likely; counted on the inner half of the bundle, the outer half is not resolved; the first arm is drawn about 8 um inside its line), length step 60.2 um from this number and the two edge arms. Open conflict: with a calculated group index of 1.682 this step gives a free spectral range of 2.96 THz, the paper measured 3.209 THz. Estimated: the pitches, tapers and unused guides at the slabs, and the layers of the test guides (by color). Assumed: the gaps between the tapers and which of the two faint test guides is layer 2 and which layer 4. The paper calls input 63 to output 2 the worst channel, with 44 crossings and 8 interlayer couplings. Drawn as in its layout drawing, this channel has 46 crossings, the most on the chip (input 2 to output 63 has 46 too), and 2 tri-layer couplers (4 film steps), the fewest; the 224 channels with a layer 5 diagonal on both sides have 6 (12 film steps). Lettering of the figure and dust are not drawn. Source: M. Fu, G. Liu, Y. Zhang, R. Proietti and S. J. B. Yoo, "Monolithic silicon photonic 32x32 thin-CLOS AWGR for all-to-all interconnections", Opt. Express 31(10), 16623 (2023), doi:10.1364/OE.482938. Layout: 344 cells, 1062 components, 1375 connections. Platform: Five silicon nitride layers in silicon oxide: 150 nm routing layers 1, 3 and 5 and 50 nm transition layers 2 and 4; guides 2.0 um and 1.4 um wide; passive, no metal. Scale: 8.8403 um/px. From the 127 um pitch of the 64 input and output guides, which span 8.001 mm and 905.1 px; the 16 rows of the single router and the 60 degree slope of the crossing guides agree; range 8.82-8.86. The photograph is a mosaic of microscope fields whose rows are shifted by up to 1.6 px at the seams. Die: Extent of the photograph plus a 10 px margin on the left, not a die outline (none is visible); the guides run on past both picture edges',
		sourceUrl: "https://doi.org/10.1364/OE.482938",
		license:
			"derived reconstruction, educational use; source figure (c) 2023 Optica Publishing Group",
		url: `${EXAMPLES_BASE_URL}/fu2023-sin-thin-clos-awgr-32x32_layout_20261222.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/fu2023-sin-thin-clos-awgr-32x32_layout_20261222.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/fu2023-sin-thin-clos-awgr-32x32_layout_20261222.lyp`,
		fileSizeMB: 2.61,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/fu2023-sin-thin-clos-awgr-32x32.png`,
	},

	{
		id: "gehl2017-si-awg-1ghz",
		name: "11-channel 1 GHz silicon AWG with 35 thermal phase shifters (reconstruction)",
		description:
			"Silicon 11-channel 1 GHz AWG: 35 switchback arms, longest 17.4 cm, 35 thermal phase shifters",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Gehl et al., Opt. Express 2017 (source figure (C) OSA, open access)",
		details:
			"Hierarchical gdsfactory reconstruction from the die photograph (Fig. 1a), its four insets (Fig. 1b-e) and the design values stated in Gehl et al., Optics Express 25(6), 6320-6334 (2017), doi:10.1364/OE.25.006320 (source figure (C) 2017 Optical Society of America, Optics Express open access). Measured and drawn: both star couplers, all 35 arms, each one continuous waveguide from star to star with equal length increments (longest 17.4 cm, increment 4636 um), two 16-turn switchbacks per arm with 6 um bends and 400 nm bend tapers, the rib section and the doped-silicon phase shifter with its contacts and leads, the 40 pads with their risers and the four metal wedges, and each phase shifter's signal and ground runs along its row. Scale from the stated 17.4 cm longest path (the 2 mm scale bar reads 6 % lower). Assumed: the split of the row metal into signal and ground runs, the split of each wedge into one sector per pad, the pad order, the lane pitch, trace widths and layer numbers. Not drawn, because the pictures do not show them: the metal paths from the row runs to the pad wedges, the joints from the phase-shifter leads to the row runs, the two common ground traces and the 22 edge couplers with their waveguides to the facets; the netlist and the layout-vs-schematic manifest still connect every heater to its pad and ground. Wire bonds and the breakout board are off chip",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=gehl2017-si-awg-1ghz",
		license:
			"derived reconstruction, educational use; source figure (C) 2017 Optical Society of America (Optics Express, open access)",
		url: `${EXAMPLES_BASE_URL}/gehl2017-si-awg-1ghz_layout_20261213.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/gehl2017-si-awg-1ghz_layout_20261213.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/gehl2017-si-awg-1ghz_layout_20261213.lyp`,
		fileSizeMB: 2.76,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/gehl2017-si-awg-1ghz.png`,
	},

	{
		id: "geravand2025-si-mrm-iq-tx",
		name: "Silicon I/Q transmitter with four microring modulators (reconstruction)",
		description:
			"Silicon coherent transmitter: 4 microring modulators, 3 tunable couplers, 5 phase heaters, 4 germanium photodetectors",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Geravand et al., Nat. Photon. 2025, chip micrograph Fig. 4(b) (CC BY)",
		details:
			'Hierarchical gdsfactory reconstruction from the chip micrograph (Fig. 4(b)), its three close-ups and the ring dimensions stated in A. Geravand, Z. Zheng, F. Shateri, S. Levasseur, L. A. Rusch, W. Shi, "Ultrafast coherent dynamics of microring modulators", Nature Photonics 19, 740-750 (2025), doi:10.1038/s41566-025-01686-1, read from arXiv:2412.17986 (CC BY 4.0). I/Q: in-phase and quadrature. Drawn: two nested interferometers behind three tunable couplers, one add-drop ring modulator with germanium photodetector and ground-signal-ground probe pads in every arm, three combiners, 12 grating couplers, 8 edge couplers, all 22 d.c. pads with every lead followed from pad to device, the trenches and two classes of dummy fill; 109 cells, 189 components, 174 connections. Stated: ring radius 10 um, coupler length 600 nm, gap 200 nm, 220 nm silicon, Advanced Micro Foundry multi-project wafer. The paper names three phase heaters for the interferometers; the picture shows five and five are drawn. Scale: 1.922 um/px (1.917-1.930) from the printed 100 um bar, the 100 um wide active-area band and the eight grating couplers at an assumed 127 um pitch. Drawn from the close-ups: ring, photodetector and tunable-coupler cells. Estimated: the position of the combiners, which lie under the lines the authors drew over the micrograph (4 um). Assumed (not stated): guide width, grating teeth, edge-coupler tapers, hidden lower metal. The layout covers the picture extent, 3967 x 1092 um; the left and lower picture edges cut the chip',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=geravand2025-si-mrm-iq-tx",
		license: "derived reconstruction, educational use; source figure CC BY 4.0",
		url: `${EXAMPLES_BASE_URL}/geravand2025-si-mrm-iq-tx_layout_20261217.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/geravand2025-si-mrm-iq-tx_layout_20261217.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/geravand2025-si-mrm-iq-tx_layout_20261217.lyp`,
		fileSizeMB: 0.53,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/geravand2025-si-mrm-iq-tx.png`,
	},

	{
		id: "guo2017a-si-16x16-dr-mzi-switch",
		name: "16 x 16 silicon Benes switch of dual-ring-assisted MZIs (reconstruction)",
		description: "Silicon 16 x 16 Benes switch: 56 dual-ring-assisted MZIs, 88 crossings, 236 pads",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Guo et al., J. Lightwave Technol. 2018, Fig. 4 (figure (C) IEEE)",
		details:
			"Hierarchical gdsfactory reconstruction from the chip micrograph (Fig. 4(a)) and the values stated in Z. Guo, L. Lu, L. Zhou, L. Shen, J. Chen, \"16 x 16 Silicon Optical Switch Based on Dual-Ring-Assisted Mach-Zehnder Interferometers\", Journal of Lightwave Technology 36(2), 225-232 (2018), doi:10.1109/JLT.2017.2751562 (source figure (C) 2017 IEEE), and in Shen et al., Opt. Express 27, 16945 (2019) on the same chip. MZI: Mach-Zehnder interferometer; MMI: multimode interference coupler; PIN: p-i-n diode. Stated: Benes network of 56 dual-ring-assisted MZI elements in 7 stages, 112 MMIs, 112 rings of 10 um radius with 4.2 um coupling length and 0.2 um gap, 112 TiN heaters, 56 PIN diodes, 88 crossed-MMI crossings, 224 power taps, 500 nm guides, 2 um connection guides with linear tapers; 36 grating couplers of 630 nm pitch and 70 nm etch for a 127 um fibre array, two U-shaped alignment loops; 220 nm SOI (IME Singapore, 248 nm DUV). Drawn: one element (two MMIs, two arms, two rings with heaters, a PIN diode on one ring, trenches, four power taps with local grating couplers, five Al leads) placed 56 times on the ring pairs measured on the picture; 971 cells, 2884 components, 2758 connections. Measured on the picture, partly by code (profiles, lattice and edge fits): the 36 coupler sites and the focusing outline of every grating coupler (about 25 um from the guide end to the grating), both reference loops, the guide bands, the element port legs, 236 pad openings, 19 double spiral waveguides with 20 of their 38 ends joined to guides, 117 small test grating couplers and 76 test guides traced with the dummy fill filtered out, an unbalanced MZI test device and 10 splitters, the lead-fan brackets and 249 pad stems and ground straps. Inferred from the stated topology and the visible ends: the 32 coupler guides, the 96 stage-link guides with all 88 crossings, and the fan runs to 168 pads and 84 ground straps in bundle order. Scale: no scale bar; 5.377 um/px (5.359-5.395) from the 127 um fibre-array pitch on the central grating couplers; the photograph covers 10.41 x 4.36 mm of the 12.1 x 4.6 mm die. Assumed: element internals, tap and crossing geometry, corner radii, spiral pitch and turns. Not drawn: the ground returns of 28 diode cathode leads (no terminal seen), 18 spiral ends with no visible guide, the strap ends at the cropped bottom edge, an unidentified dark band along the long test line, the dummy fill, and test leads under the figure's label and the authors' red dashes",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=guo2017a-si-16x16-dr-mzi-switch",
		license: "derived reconstruction, educational use; source figure (C) 2017 IEEE",
		url: `${EXAMPLES_BASE_URL}/guo2017a-si-16x16-dr-mzi-switch_layout_20261220.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/guo2017a-si-16x16-dr-mzi-switch_layout_20261220.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/guo2017a-si-16x16-dr-mzi-switch_layout_20261220.lyp`,
		fileSizeMB: 3.95,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/guo2017a-si-16x16-dr-mzi-switch.png`,
	},

	{
		id: "harris2017-si-26-mode-processor",
		name: "26-mode programmable nanophotonic processor (reconstruction)",
		description:
			"88 interferometers in 11 columns, 176 thermo-optic phase shifters, 26 guides, 194 bond pads",
		category: "photonics",
		source: "other",
		attribution: "Reconstructed from the die picture, Harris et al., Optica 2018, Fig. 2(a)",
		details:
			'Hierarchical gdsfactory reconstruction from the die picture (Fig. 2(a), read on the larger copy in Harris et al., Optica 5(12), 1623 (2018), with the metal also read on the sharper color copy of the paper), the close-up of one interferometer (Fig. 2(b)), the mesh (Fig. 1(a)) and the Methods: 88 interferometers in 11 columns of 3 to 13, 176 driven phase shifters, 26 guides from facet to facet with inverse tapers, 194 bond pads and 17 ground buses. The pads count out exactly: 18 carry the ground buses, the other 176 each drive one phase shifter through a lead of its own, with the return shared by the phase shifters on a bus. 93 of these leads are followed on the pictures; for the other 83, parts of the way or the place in a stack of close leads are inferred from the visible lines, the order of the leads and the pads left over. The lower arm of each interferometer has a second phase shifter with contacts but no wiring, as on the close-up (88 in all). The least certain are the leads stacked side by side above columns 5 and 6 at the top edge, five leads on hidden lower metal at the bottom edge, and single leads of columns 3, 7 and 8 where a visible line ends beside or under other metal. Inferred as well: guides where metal covers them. Assumed: the gap of the couplers and the exact position of the rows of dummy metal squares outside the mesh columns, which the picture shows as an even tone. Source: N. C. Harris, G. R. Steinbrecher, J. Mower, Y. Lahini, M. Prabhu, D. Bunandar, C. Chen, F. N. C. Wong, T. Baehr-Jones, M. Hochberg, S. Lloyd and D. Englund, "Quantum transport simulations in a programmable nanophotonic processor", Nature Photonics 11, 447 (2017), doi:10.1038/nphoton.2017.95. Layout: 271 cells, 1095 components, 1403 connections. Platform: Silicon-on-insulator, 500 x 220 nm waveguides with a 90 nm partial etch, doped-silicon thermo-optic phase shifters, two aluminium layers and two via layers. Scale: 5.277 um/px. From the stated 25.4 um spacing of the guides at both facets (4.8128 px). The bond pad pitch (18.98 px, if it is 100 um) gives 5.269 and the stated die size 5.24 (two digits); range 5.267-5.289. Die: Bright rim of the die on the picture at the scale used; the paper states 4.9 x 2.4 mm (p.2)',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=harris2017-si-26-mode-processor",
		license:
			"derived reconstruction, educational use; source figure (c) 2018 Optical Society of America",
		url: `${EXAMPLES_BASE_URL}/harris2017-si-26-mode-processor_layout_20261222.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/harris2017-si-26-mode-processor_layout_20261222.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/harris2017-si-26-mode-processor_layout_20261222.lyp`,
		fileSizeMB: 2.95,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/harris2017-si-26-mode-processor.png`,
	},

	{
		id: "hu2025a-mems-benes-switch",
		name: "Silicon photonic MEMS 64 x 64 Benes switch (reconstruction)",
		description:
			"Silicon photonic MEMS 64 x 64 Benes switch: 352 switch cells, 1824 waveguide crossings",
		category: "photonics",
		source: "other",
		attribution: "Reconstructed from Hu et al., Nat. Commun. 2025 (source figure CC BY-NC-ND)",
		details:
			"Hierarchical gdsfactory reconstruction from the micrograph (Fig. 4a), the switch-cell and shuffle close-ups and the design values of Hu et al., Nature Communications (2025), doi:10.1038/s41467-024-55528-9 (published article CC BY-NC-ND; arXiv copy under the arXiv non-exclusive license). 352 switch cells, 1824 crossings and 128 grating couplers, all 64 paths connected, per-path bend, crossing and waveguide-width lengths fitted to Supplementary Table 2; stage and lattice positions measured on the picture; grating period and taper lengths assumed; test structures and the die outline beyond the 10 x 5.3 mm switch footprint not drawn",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=hu2025a-mems-benes-switch",
		license:
			"derived reconstruction, educational use; source figure CC BY-NC-ND (published article)",
		url: `${EXAMPLES_BASE_URL}/hu2025a-mems-benes-switch_layout_20261212.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/hu2025a-mems-benes-switch_layout_20261212.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/hu2025a-mems-benes-switch_layout_20261212.lyp`,
		fileSizeMB: 8.77,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/hu2025a-mems-benes-switch.png`,
	},

	{
		id: "hulme2015-si-iii-v-beam-scanner",
		name: "Hybrid silicon 2D beam scanner (reconstruction)",
		description:
			"Two tunable lasers, 32 phase and amplifier channels, grating emitters, lens and 32 photodiodes",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Hulme et al., Opt. Express 2015, Fig. 7(a), and the stated dimensions",
		details:
			'Hierarchical gdsfactory reconstruction from the die picture (Fig. 7(a)), the layout drawing (Fig. 1), the laser schemes (Fig. 2), electron microscope pictures (Figs. 9, 13 and 14) and the text. The 132 components that the paper lists are drawn: 2 tunable lasers, 34 amplifiers, 32 phase modulators, 31 couplers, a graded index lens and 32 photodiodes. With the 32 grating emitters this is 164, the number the paper gives. Followed through the drawn connections, each laser reaches all 32 emitters through five coupler stages; the channels are not equally long (11.26 to 11.86 mm as drawn), and the paper does not ask for it. Every device has a signal pad, only the two gain sections of the upper laser share one: 105 signal pads, and three separate ground areas with 5 ground pads. The paper speaks of 101 signals and does not break the number down. Pads, leads, ground areas, amplifiers, modulators and most guides are measured on the die picture, a microscope mosaic whose tiles were moved back into line first. One amplifier lies in a strip that the mosaic lost; its place follows from the spacing. Guides under metal follow the layout drawing. The order of the guides from the lens to the photodiodes is inferred: it is the only one without crossings. The holes of the lens (radius 65 to 75 nm) are far below the picture resolution and their places are not listed, so the lens is drawn as its slab and the area of the holes. The two ring lengths of each laser and the bodies of the couplers are estimated; implant edges and the metals between two photodiodes are assumed. The small squares are openings in the silicon on a 50 um lattice, measured on the picture, also between the amplifiers and in the modulators. Ten metal shapes without a lead, a III-V frame around the photodiodes and colored marks at the edges are drawn as seen; their use is not stated. The eight dumbbells among them are probably intermediate bond pads for the lasers. Source: J. C. Hulme et al., "Fully integrated hybrid silicon two dimensional beam scanner", Optics Express 23(5), 5861 (2015), https://doi.org/10.1364/OE.23.005861. Layout: 486 cells, 578 components, 700 connections. Platform: Hybrid silicon: bonded III-V on silicon-on-insulator with 500 nm silicon and 1 um buried oxide, rib guides etched 275 nm deep. Scale: 10.76 um/px. From the 3 mm channel amplifiers, the stated die size and the 2 mm phase modulators, which agree within 1.1 %; range 10.69-10.84. Die: The paper states 11.5 x 6 mm (p.8); the length as drawn is 0.7 % less',
		sourceUrl: "https://doi.org/10.1364/OE.23.005861",
		license:
			"derived reconstruction, educational use; source figures ©2015 Optical Society of America",
		url: `${EXAMPLES_BASE_URL}/hulme2015-si-iii-v-beam-scanner_layout_20261225.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/hulme2015-si-iii-v-beam-scanner_layout_20261225.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/hulme2015-si-iii-v-beam-scanner_layout_20261225.lyp`,
		fileSizeMB: 1.62,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/hulme2015-si-iii-v-beam-scanner.png`,
	},

	{
		id: "ikeda2020-si-wss-16ch",
		name: "2 x 2 16-channel silicon wavelength-selective switch with contra-directional couplers (reconstruction)",
		description:
			"Silicon 2 x 2 16-channel WSS: 32 contra-directional couplers, 16 thermo-optic MZ switches",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Ikeda et al., Opt. Express 2020 (source figure (C) OSA, open access)",
		details:
			"Hierarchical gdsfactory reconstruction from the circuit micrograph (Fig. 2), the single-channel micrograph with its 70 um scale bar (Fig. 1) and the design values stated in Ikeda et al., Optics Express 28(18), 26861-26869 (2020), doi:10.1364/OE.402546 (source figure (C) 2020 Optical Society of America, OSA Open Access Publishing Agreement). Drawn: sixteen cells, each two Gaussian-apodized sidewall-corrugated contra-directional couplers (350 / 450 nm guides, 250 nm gap, grating periods 351-386 nm read from Fig. 5) and one thermo-optic MZ switch with a heater on each arm, cascaded along a three-row serpentine of the two buses, and the polarizers at the ports; both inputs connect to both outputs through every cell. Measured on the micrographs: cell geometry, row and route positions, polarizer legs, column metal strips, the heater leads and one class of dummy fill squares. Scale 4.35 um/px (4.33-4.37), carried from the Fig. 1 bar through one unit cell. Assumed or estimated: routing width, bend radii, coupler gaps, apodization width, heater width and the widths and order of leads that run side by side in one band. Not drawn, because the micrograph does not show them: the edge couplers, the 40 bond pads in the pad rows along the die edges (Fig. 3) with the strip lines to them, and one lead part (channel 2, lower arm); they are listed in the netlist and the layout-vs-schematic manifest. The die size is not stated; the layout covers the circuit on the micrograph",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=ikeda2020-si-wss-16ch",
		license:
			"derived reconstruction, educational use; source figure (C) 2020 Optical Society of America under the terms of the OSA Open Access Publishing Agreement",
		url: `${EXAMPLES_BASE_URL}/ikeda2020-si-wss-16ch_layout_20261213.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/ikeda2020-si-wss-16ch_layout_20261213.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/ikeda2020-si-wss-16ch_layout_20261213.lyp`,
		fileSizeMB: 2.89,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/ikeda2020-si-wss-16ch.png`,
	},

	{
		id: "infinera-pic",
		name: "Infinera 1.6 Tb/s PIC (reconstruction)",
		description: "Reconstructed PIC layout with its full cell hierarchy",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from the siliconpr0n.org micrograph by evilmonkeyz; map from outside5sigma.com",
		details:
			"Hierarchical gdsfactory reconstruction from the siliconpr0n.org micrograph by evilmonkeyz; component map from outside5sigma.com",
		sourceUrl: "https://outside5sigma.com/infinera-pic-map/",
		license: "derived reconstruction, educational use",
		url: `${EXAMPLES_BASE_URL}/infinera_pic_layout_20261205.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/infinera_pic_layout_20261205.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/infinera_pic_layout_20261205.lyp`,
		fileSizeMB: 2.15,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/infinera-pic.png`,
	},

	{
		id: "jayatilleka2019-si-16x16-ring-switch",
		name: "16 x 16 silicon microring crossbar switch with photoconductive heaters (reconstruction)",
		description:
			"Silicon 16 x 16 ring switch: 256 microrings with photoconductive heaters, 256 crossings, 256 pads",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Jayatilleka et al., Optica 2019, micrograph Fig. 5 (OSA Open Access)",
		details:
			'Hierarchical gdsfactory reconstruction from the microscope picture of the switch and its unit-cell close-up (Fig. 5) and the values stated in H. Jayatilleka, H. Shoman, L. Chrostowski, S. Shekhar, "Photoconductive heaters enable control of large-scale silicon photonic ring resonator circuits", Optica 6(1), 84-91 (2019), doi:10.1364/OPTICA.6.000084, read from arXiv:1812.09317v2 (source figure (C) 2019 Optical Society of America under the terms of the OSA Open Access Publishing Agreement). Drawn: one unit cell (add-drop ring, waveguide crossing, photoconductive heater with its inner and outer contacts, signal lead to its pad, ground tap) drawn from the close-up and placed 256 times on the pad lattice measured on the picture, including the cells under the light paths and boxes the authors drew over it; the 16 column and 16 row guides to the picture edges, 16 row ground strips and the ground bus at the right edge; each pad traced to the centre contact of its ring and every outer contact to ground; 111 cells, 2417 components, 2624 connections. Stated: 256 unit cells, ring radius 8 um, heater an n-doped quarter of the ring 12.55 um long, 80 x 80 um pads, 2.35 x 2.6 mm printed on the figure (6.11 mm2), foundry process without changes (Advanced Micro Foundry). The routes L1, L16 (one ring each) and the diagonal (31 rings, 30 crossings) run through the drawn netlist. Scale: no scale bar; 1.934 um/px (1.928-1.940) from the printed 2.35 mm height; the printed 2.6 mm width gives 1.956 and the 80 um pads 1.937. Lattice: pitch 148.3 x 148.4 um, fitted on 255 cells (rms 0.8 px). Measured on the close-up (0.12 um/px): guide slab band, crossing outline, contacts, lead, vias, ground tap, light squares. Estimated or assumed: guide core width (0.5 um), ring gap (0.2 um), crossing core, heater position on the ring and the outer doped region. Drawn but not identified: the row of light squares beside each pad and the dark rectangles east of the last pad column. Not drawn: the couplers of the 16 inputs, 16 bar outputs and 16 cross outputs, which are off the picture and of unstated type (48 components, listed in the layout-vs-schematic manifest), the marks at the row-guide ends in both edge bands and the sub-micron dots inside the light squares',
		sourceUrl:
			"https://outside5sigma.com/photonics-atlas/chips?id=jayatilleka2019-si-16x16-ring-switch",
		license:
			"derived reconstruction, educational use; source figure (C) 2019 Optical Society of America, OSA Open Access Publishing Agreement",
		url: `${EXAMPLES_BASE_URL}/jayatilleka2019-si-16x16-ring-switch_layout_20261218.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/jayatilleka2019-si-16x16-ring-switch_layout_20261218.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/jayatilleka2019-si-16x16-ring-switch_layout_20261218.lyp`,
		fileSizeMB: 0.34,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/jayatilleka2019-si-16x16-ring-switch.png`,
	},

	{
		id: "liu2023-tfln-wdm-tx",
		name: "TFLN 4-channel WDM transmitter (reconstruction)",
		description: "TFLN transmitter: 4 Fabry-Perot modulators and a grating-filter WDM multiplexer",
		category: "photonics",
		source: "other",
		attribution: "Reconstructed from Liu et al., Light Adv. Manuf. 2023 (CC BY 4.0)",
		details:
			"Hierarchical gdsfactory reconstruction from the die picture and design values of Liu et al., Light: Advanced Manufacturing 4, 13 (2023), doi:10.37188/lam.2023.013 (source figure CC BY 4.0)",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=liu2023-tfln-wdm-tx",
		license: "derived reconstruction, educational use; source figure CC BY 4.0",
		url: `${EXAMPLES_BASE_URL}/liu2023-tfln-wdm-tx_layout_20261210.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/liu2023-tfln-wdm-tx_layout_20261210.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/liu2023-tfln-wdm-tx_layout_20261210.lyp`,
		fileSizeMB: 0.27,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/liu2023-tfln-wdm-tx.png`,
	},

	{
		id: "lu2015d-si-4x4-benes-switch",
		name: "4 x 4 silicon Benes switch with ring-assisted interferometers (reconstruction)",
		description:
			"Six switch elements with two racetrack rings each, 12 diodes, 12 heaters, crossing test rows",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Lu et al., IEEE PTL 2015, chip picture Fig. 2(a), and stated dimensions",
		details:
			'Hierarchical gdsfactory reconstruction from the chip picture (Fig. 2(a)), the close-up of one switch element (Fig. 2(b)), the circuit drawing (Fig. 1) and the stated dimensions: six 2 x 2 switch elements with a racetrack ring on each arm, two crossings between the stages, an output tap in each output guide, ten fibre-array couplers, four test ports and 14 rows of 10, 20 or 30 crossings for loss tests. The pads count out exactly: each of the 12 diodes and 12 heaters has a pad of its own, and the inner contacts share one wide pad per kind, so there are two separate returns, not one common ground. All 36 leads were followed on the picture from pad to ring. Inferred: the light runs from right to left on the picture, because the output taps lie on the left and the short contact of the rings is on the output side in the circuit drawing; from the same reading the pads at the top edge drive the diodes and the pads at the bottom edge the heaters. Elements 1, 3 and 5 are taken as the upper row, as in the drawing of the paper; the picture does not number them. Guides hidden under leads follow the circuit drawing; the upright part of output 4 is visible only in part, between two leads. The close-up and the picture of the bonded chip are printed mirrored, so the picture of the whole chip may be too, and the real chip may be the mirror image of this layout. Two of the fibre couplers are joined by a loop of unstated use. Measured on the pictures: bend radii, pads, leads, straps, the etched band beside the guides and the length of the coupler tapers. Assumed: the bend behind the output taps, contact holes, doping outlines, the short tapers at the 2 x 2 couplers and the fill of the grating lines. The gap and the length of the output taps are as the paper states, but with the assumed bend behind them the drawn taps couple more strongly than the paper\'s: calculated, about 7.8 to 8.8 dB (range 6.4 to 11) is lost towards the fibre array, against the stated 6.2 dB. The coupler of one test guide is left out, because the photograph ends there. Source: L. Lu, L. Zhou, Z. Li, D. Li, S. Zhao, X. Li and J. Chen, "4 x 4 Silicon Optical Switches Based on Double-Ring-Assisted Mach-Zehnder Interferometers", IEEE Photonics Technology Letters 27(23), 2457-2460 (2015), https://doi.org/10.1109/LPT.2015.2470133. Layout: 137 cells, 295 components, 288 connections. Platform: Silicon-on-insulator with 220 nm silicon on 2 um of buried oxide, 60 nm slab, p-i-n diodes and doped silicon heaters in the rings, one level of aluminium. Scale: 4.01 um/px. From the stated chip width, the 200 um scale bar and repeated parts (fibre couplers at 127 um and test rows at round spacings, both assumed); range 3.98-4.06. The scale bar alone gives 4.06. Die: Stated chip size with pads and fibre couplers (3.4 x 1.6 mm). The edge of the die is not visible on the picture; the frame in the layout only encloses the drawn parts',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=lu2015d-si-4x4-benes-switch",
		license: "derived reconstruction, educational use; source figure (C) 2015 IEEE",
		url: `${EXAMPLES_BASE_URL}/lu2015d-si-4x4-benes-switch_layout_20261228.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/lu2015d-si-4x4-benes-switch_layout_20261228.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/lu2015d-si-4x4-benes-switch_layout_20261228.lyp`,
		fileSizeMB: 0.39,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/lu2015d-si-4x4-benes-switch.png`,
	},

	{
		id: "dasmahapatra2014-si-8x7-crosspoint",
		name: "8 x 7 silicon crosspoint switch with fifth-order ring resonators (reconstruction)",
		description:
			"56 elements with five coupled rings each; the 56 control pads lie outside the photograph",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from DasMahapatra et al., IEEE JSTQE 2014, Figs. 1 and 2, and stated dimensions",
		details:
			'Hierarchical gdsfactory reconstruction from the microscope picture (Fig. 1(b)), the circuit drawing (Fig. 1(a)), the mask figure of one switch element (Fig. 2) and the stated dimensions: 56 switch elements in seven rows and eight columns, each with five coupled racetrack rings, two heaters in parallel and a crossing of the two guides, 19 fibre couplers, a ground line per row and a control lead per element. All 56 light paths were followed through the layout to their output. The 56 control pads lie outside the picture and are not drawn: the control leads end at the picture edge, and the 14 ground pads are cut there. The rings, heaters and crossings are too small to be seen on the picture; they follow the mask figure and the stated values. The stated numbers do not fit together: the paper gives 72.1 um for the longest couplers, which would make rings 207 um long, and 200 um for the ring length. The longest couplers are drawn 68.6 um, which gives 200 um and the ring height of the mask figure. Where the mask figure and the picture disagree the picture is followed: the ground and the control side of the element are exchanged, and the gold ends 13 and 6 um further out, so the heater ends are drawn longer. The stated heater length of 330 um is taken as the part over the rings; from gold to gold a heater is drawn 502 um long. The bright upright strip beside column 8 is not named in the paper. It is not gold, because it would short the leads of columns 5 to 8 and the ground lines; it is drawn below the gold as silicon, which is inferred. Also inferred: the crossings lie under the edge of the ground lines, and guides hidden by gold follow the circuit drawing. The paper lists four paths as not connected because of open circuits (inputs 6, 7 and 8 to output 4, input 8 to output 3); where the breaks are is not stated, and the leads are drawn intact. Assumed: the bends outside the array, the grating lines, three of the four tapers of each crossing and the open ends of the row guides. Two faint lines at the upper edge of the picture, with both ends hidden, are left out. Source: P. DasMahapatra, R. Stabile, A. Rohit and K. A. Williams, "Optical Crosspoint Matrix Using Broadband Resonant Switches", IEEE Journal of Selected Topics in Quantum Electronics 20(4), 5900410 (2014), https://doi.org/10.1109/JSTQE.2013.2296746. Layout: 217 cells, 625 components, 705 connections. Platform: Silicon-on-insulator with 220 nm silicon on 2 um of buried oxide and 1.2 um of oxide above, Ti/Pt heaters, one level of gold. Scale: 2.5 um/px. On a straightened copy of the picture, from the stated spacings of the guides: 250 um across and 300 um down; range 2.46-2.54 across and 2.36-2.54 down. The text names the two the other way round, which neither the picture nor the 100 um bar of the mask figure allows. The copy takes out a difference of 5.9 percent between the two directions; if the picture is not stretched, the rows are 283 um apart. Die: The chip size is not stated and the picture ends inside the chip; the frame in the layout is the edge of the picture',
		sourceUrl:
			"https://outside5sigma.com/photonics-atlas/chips?id=dasmahapatra2014-si-8x7-crosspoint",
		license: "derived reconstruction, educational use; source figure (C) 2013 IEEE",
		url: `${EXAMPLES_BASE_URL}/dasmahapatra2014-si-8x7-crosspoint_layout_20261228.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/dasmahapatra2014-si-8x7-crosspoint_layout_20261228.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/dasmahapatra2014-si-8x7-crosspoint_layout_20261228.lyp`,
		fileSizeMB: 0.37,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/dasmahapatra2014-si-8x7-crosspoint.png`,
	},

	{
		id: "yu2025c-si-sin-8x8x2-crossbar",
		name: "8 x 8 x 2-wavelength switch with coupled silicon nitride rings (reconstruction)",
		description:
			"64 elements with four nitride rings and four heaters each, 320 pads, 43 edge couplers",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Yu et al., ACP 2025, chip photograph Fig. 3, and stated dimensions",
		details:
			'Hierarchical gdsfactory reconstruction from the photograph of the chip (Fig. 3), the circuit drawings (Figs. 1 and 2) and the stated dimensions: 64 switch elements with two pairs of coupled nitride rings each, one pair per wavelength, silicon row guides below and upper nitride column guides above the rings, 64 crossings between the two levels, 43 edge couplers and part of a test structure. The counts close: 256 rings and heaters, 128 routes, and five pads per element, four drives and one common return. Stated: guide widths at the rings and crossings, the three gaps, the counts. Measured on the photograph: places of all pads, lines, contacts and couplers, bend radii of the column guides, the bright silicon between the elements. Estimated: ring radius 37.9 um (37.0-38.8), from the distance between row and column guide and the stated gaps, since the paper does not give it; metal lines 8.5 um wide (7-11). Inferred: the course of the heaters along the rings, of which only the contacts are visible; the order of the guides in the bundles at the left and right edge; the wide part of the column guides between two rows. Assumed: 0.5 um routing silicon, all tapers and coupler tips, nitride for the column guides down to the couplers, silicon for the reference loops and the test guides, and that the bright spots around the rings are openings. Not resolved: the gap between the middle pad and the line of the upper right pad in each element, under about 3 um; it is drawn open, because the heater would be shorted otherwise. The tinted areas between the elements and at the die edges are drawn as outlines on a layer of their own; they are probably dummy fill, their pattern is not resolved. The nitride of the column guides is kept down to the left couplers, but the photograph shows their bundle changing from green to grey at the lower left corner, which may be a change of layer that the paper does not describe. Three bright bars at the lower edge of the photograph are drawn on a marker layer, not identified. Left out: faint rims beside the openings, a thin bent line at the lower right that is probably a hair or a scratch, a short bright mark beside the test structure, and the lower ring of the test structure, which lies below the edge of the photograph. Source: Y. Yu, L. Lu, Y. Zhou, X. Li, J. Chen, W. Bao, W. Gao and L. Zhou, "8 x 8 x 2-lambda optical switch based on 3D integrated dual coupled microring resonators", Asia Communications and Photonics Conference (ACP) 2025, https://doi.org/10.1109/ACP66871.2025.11350790. Layout: 222 cells, 1678 components, 1711 connections. Platform: Silicon with two silicon nitride layers above it (Advanced Micro Foundry); one metal level drawn. Scale: 6.945 um/px. From the 127 um pitch of the two fibre arrays (assumed, the usual pitch), range 6.80-6.96. The stated chip size would give less: 6.87 from the length and 6.82 from the height, which by itself excludes 6.945. At those values the arrays would have a pitch of 125.6 or 124.6 um. Die: Between the two cleaved edges and the upper and lower end of the photograph, at the scale used. The paper states 5.5 x 3.3 mm; the drawn size is 1.1 and 1.9 percent larger, for a reason that is not known. The photograph cuts a test structure at its lower edge, so the die may reach a little further',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=yu2025c-si-sin-8x8x2-crossbar",
		license: "derived reconstruction, educational use; source figure (c) 2025 IEEE",
		url: `${EXAMPLES_BASE_URL}/yu2025c-si-sin-8x8x2-crossbar_layout_20261228.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/yu2025c-si-sin-8x8x2-crossbar_layout_20261228.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/yu2025c-si-sin-8x8x2-crossbar_layout_20261228.lyp`,
		fileSizeMB: 0.87,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/yu2025c-si-sin-8x8x2-crossbar.png`,
	},

	{
		id: "doerr2011d-inp-dp-coherent-rx",
		name: "InP dual-polarization, dual-quadrature coherent receiver (reconstruction)",
		description:
			"Two polarization splitters with heaters, two 2 x 4 hybrids, eight photodiodes, 24 pads",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Doerr et al., IEEE PTL 2011, Figs. 1 to 3, and stated dimensions",
		details:
			'Hierarchical gdsfactory reconstruction from the printed waveguide layout (Fig. 1(c)), the chip photograph (Fig. 1(d)), the splitter drawing (Fig. 2), the cross-sections (Fig. 3) and the values stated in Doerr et al. 2011: two Mach-Zehnder polarization splitters with heaters in the cladding of their arms, two 2 x 4 multimode hybrids, eight photodiodes in four series pairs, six bias capacitors, 21 receiver pads, a test photodiode with three pads and a straight test guide. Guide courses, mesas and metal are measured on the two pictures; splitter couplers, tapers and arms on Fig. 2, which has no scale and is scaled by the spacing of the end contacts along the guides and of the two arms across them, both measured on the chip pictures. One picture pixel is 6 um, so guide widths, bend shapes below that size and the marks are estimates. Inferred, not stated in the paper: the positive bias reaches the middle capacitor plates through an InP mesa under the negative line, and two thin arms beside that line; the polarity of the photodiodes, and with it the names of the positive and negative bias pads, which the paper does not label; the InP mesas as lower plates of the capacitors; which guide is the straight test guide and which diode the test photodiode; the slot between pad and capacitor mesas; the dark spots on the bias plates as openings to the lower capacitor plates; the upper arm of each splitter as the narrow one, from Fig. 2; the roles of the three test pads, the third as a second ground. Estimated or assumed: the hybrid width of 24 um, eight equal photodiode bodies, their absorber and contact plan, all opening sizes, the port places and unused tapers of the hybrids, crossings without widening, and the guide end at the right edge as part of the next chip. The receiver photodiodes have one n contact where the cross-section in Fig. 3 shows two, and the chip has six capacitor plates where Fig. 1(b) draws eight capacitors, the middle plates serving two pairs each. Not drawn: a bright band along the upper chip edge and two bright spots in the lettering. The paper does not say which polarization goes to which hybrid nor which pair is in-phase or quadrature; the parts are named by place. Source: C. R. Doerr, L. Zhang, P. J. Winzer, N. Weimann, V. Houtsma, T.-C. Hu, N. J. Sauer, L. L. Buhl, D. T. Neilson, S. Chandrasekhar and Y. K. Chen, "Monolithic InP Dual-Polarization and Dual-Quadrature Coherent Receiver", IEEE Photon. Technol. Lett. 23(11), 694-696 (2011), https://doi.org/10.1109/LPT.2011.2123088. Layout: 89 cells, 114 components, 130 connections. Platform: InGaAsP ridge guides under n-InP on semi-insulating InP, one epitaxial step with the InGaAs photodiode layers on top, one lift-off Ti/Pt/Au metal on glass and benzocyclobutene. Scale: 6.16 um/px. No scale bar. From the stated chip length of 5.9 mm (6.163 um/px), which puts the pads on a 150 um pitch (6.160 um/px); range 6.11-6.22. The stated splitter length of 1.6 mm and chip height of 0.7 mm agree within their rounding. Die: As drawn: the chip on the photograph (957.4 x 112.3 px) at 6.16 um/px. Stated as 5.9 mm x 0.7 mm',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=doerr2011d-inp-dp-coherent-rx",
		license: "derived reconstruction, educational use; source figure (c) 2011 IEEE",
		url: `${EXAMPLES_BASE_URL}/doerr2011d-inp-dp-coherent-rx_layout_20261230.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/doerr2011d-inp-dp-coherent-rx_layout_20261230.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/doerr2011d-inp-dp-coherent-rx_layout_20261230.lyp`,
		fileSizeMB: 0.18,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/doerr2011d-inp-dp-coherent-rx.png`,
	},

	{
		id: "bundalo2022-si-4ch-transceiver",
		name: "Silicon four-channel transceiver for 1310 nm (reconstruction)",
		description:
			"Four modulators, four photodiodes, driver and amplifier landing pads, nearly every lead traced",
		category: "photonics",
		source: "other",
		attribution: "Reconstructed from Bundalo et al., JSTQE 2022, die photograph Fig. 4, CC BY 4.0",
		details:
			'Hierarchical gdsfactory reconstruction from the die photograph (Fig. 4, p.4). A grating coupler below the laser bench feeds four Mach-Zehnder modulators over three splitters; each modulator has its own output coupler. Four more couplers feed four photodiodes beside the amplifier. The driver and the amplifier die are not drawn: their flip-chip pads are, with all leads to the bond pads at the die edges. Counts: the paper states 69 driver contacts and 75 bond pads; the photograph shows 59 and 74, and these are drawn. The 70 amplifier contacts agree. Contacts 8 and 12 of the right amplifier column have no visible lead on any side: each keeps a net of its own and is given neither to the ground nor to the supply. Contact 8 of the left amplifier column has its high-speed line but, unlike the other ground places there, no strap to the amplifier ground: it keeps a net of its own. Inferred: the upper ends of the modulator input splitters and the arms below the line, the last 45 um of each heater lead, the splitter that feeds both ends of each photodiode, and the roles ground, supply, bias and termination, from place and connection. Inside the modulator slots the guide is not seen apart from the thin signal conductor; that it lies left of this conductor is inferred from its place above the line. Assumed: guide width 0.4 um, metal levels and contacts, type of the splitters, standard gdsfactory grating couplers (teeth not resolved), the inside of photodiodes and edge couplers. The photodiodes lie in black boxes: the germanium strip with a p side on the left and an n side on the right is assumed; the paper states neither type nor polarity. The modulator line is drawn with separate T-shaped electrodes on unbroken conductors. This is an assumption: the photograph shows no period along the line, and the drawn period of 9 um is too fine to be expected there. Arrangement after Patel et al., Opt. Express 23, 14263 (2015), scaled to the measured slot; the sizes are not values of that paper. The left arm of each modulator lies between a ground and its signal conductor, the right arm between the centre bias conductor and its signal conductor. Which side of each junction is p and which n is assumed: p left, n on the signal side. With this polarity both arms are reverse biased only while the driver holds both signal conductors above the ground and above the centre conductor; the centre conductor alone cannot do it. The grey bar beside each photodiode is drawn as an element in parallel; its kind is not stated. The round solder balls on the 129 flip-chip pads are drawn as on the photograph, centred on their pads. Seen but not drawn: a light band below the four black squares at the end of each modulator line, kind not known (closed metal there would join the signals to the grounds); darker areas between the conductors at both ends of each line, probably without metal fill; two small black boxes where the outputs of the second and third splitter part. Left out: the metal fill, whose pattern is not resolved, and a cut structure of the next die at the lower edge. Source: I.-L. Bundalo et al., "PIXAPP Photonics Packaging Pilot Line - Development of a Silicon Photonic Optical Transceiver With Pluggable Fiber Connectivity", IEEE Journal of Selected Topics in Quantum Electronics 28(3), 8300311 (2022), https://doi.org/10.1109/jstqe.2022.3158891. Layout: 193 cells, 469 components, 536 connections. Platform: Silicon on insulator, designed and made by imec (stated); two metal levels read from the photograph; driver and amplifier dies flip-chip bonded on the chip. Scale: 2.856 um/px. Range 2.845-2.870; the picture has no scale bar. The stated 5.1 mm is met from facet to facet; the whole silicon outline of the picture is then about 3 % larger. The pitches of the fibre couplers (250 um) and of the pads (125 um) agree with this value, but they are assumed, not stated. Die: Between the two light facets in x, from the upper silicon edge to the lower saw edge in y; the paper states a footprint of 5.1 x 5.1 mm',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=bundalo2022-si-4ch-transceiver",
		license: "derived reconstruction; source figure CC BY 4.0",
		url: `${EXAMPLES_BASE_URL}/bundalo2022-si-4ch-transceiver_layout_20261231.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/bundalo2022-si-4ch-transceiver_layout_20261231.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/bundalo2022-si-4ch-transceiver_layout_20261231.lyp`,
		fileSizeMB: 0.81,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/bundalo2022-si-4ch-transceiver.png`,
	},

	{
		id: "geravand2025a-si-oband-mrm-iq-tx",
		name: "Silicon O-band I/Q transmitter with four microring modulators (reconstruction)",
		description:
			"Four ring modulators, two 14-turn metal spirals, 48 isolation trenches, 12 heaters, 27 pads",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Geravand et al., SiPhotonics 2025, chip photograph Fig. 1(a), and stated dimensions",
		details:
			'Hierarchical gdsfactory reconstruction from the die photograph and the close-up of the four rings (Fig. 1(a)). Two nested interferometers behind three tunable couplers, one add-drop ring modulator with photodetector in every arm, five phase shifters and all 22 wirebond pads with every lead followed from pad to device. Ring radius (10 um) and coupler gap (170 nm) are the values of the group\'s earlier paper on the same device (ACP / IPOC 2024). The rings work in pairs between two signal pads; the electrode shared by a pair is joined to a d.c. pad through a square metal spiral, probably a bias inductor (function inferred from the wiring), drawn with about 14 turns, the coarsest pitch that fits the photograph; about 25 turns at 2.2 um cannot be excluded. All 48 isolation trenches of the photograph are drawn, among them the curved ones between the rings. The paper does not mention the spirals. They are drawn on the lower metal (inferred from the colour); line and gap (2.05 um each) are assumed, only the sum is seen. The silicon field between the two signal pads of a pair is probably a load resistor (function inferred, resistance not known). The contacts from metal to silicon and the p and n areas are not resolved and not drawn. One pad on the upper edge has no visible lead and is left unconnected. The schematic of the paper shows one phase shifter per pair of arms; the photograph shows one on every arm, and five are drawn. Hidden and inferred: the left ends of the edge couplers and of the trenches beside them, under the drawn fibre array, the loops behind three of the four photodetectors, two guide corners under leads, the link from the outer window of each spiral to its first turn. Assumed: guide width 0.4 um, also inside the four return guides with a slab band, period and depth of the grating teeth, positions of the guides at the 3 dB couplers, contact shapes under the metal, pad openings. Estimated: width of the 3 dB couplers (2.9 um), and the span of the grating teeth, drawn across the whole fan because single teeth are not resolved. The etch depth of the silicon fields between the signal pads is not known; they are drawn as partly etched silicon, like the fields round the rings. The photograph is stitched, with steps of up to 3.5 pixels; the layout has straight guides on the levels of its middle part. Source: A. Geravand et al., "Microring Modulator-Based O-Band Coherent Transmission: 400-Gbps Net Rate per Polarization", IEEE Silicon Photonics Conference (SiPhotonics), paper ThC7 (2025), https://doi.org/10.1109/SiPhotonics64386.2025.10985070. Layout: 136 cells, 207 components, 175 connections. Platform: Silicon on insulator, 220 nm silicon, TiN heaters, germanium photodetectors, deep isolation trenches, two metal levels; foundry not named. Scale: 2.87 um/px. From the 660 um label of the core area on the close-up, carried over to the die photograph by the four rings (2.863), and the grating couplers at an assumed 127 um pitch (2.880); range 2.855-2.882. The 100 um label of the short side of the same area is 4.4 % off. Die: Photographed part, not the die; the left and right picture edges cut the chip',
		sourceUrl:
			"https://outside5sigma.com/photonics-atlas/chips?id=geravand2025a-si-oband-mrm-iq-tx",
		license: "derived reconstruction, educational use; source figure (c) 2025 IEEE",
		url: `${EXAMPLES_BASE_URL}/geravand2025a-si-oband-mrm-iq-tx_layout_20261230.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/geravand2025a-si-oband-mrm-iq-tx_layout_20261230.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/geravand2025a-si-oband-mrm-iq-tx_layout_20261230.lyp`,
		fileSizeMB: 0.6,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/geravand2025a-si-oband-mrm-iq-tx.png`,
	},

	{
		id: "lee2022-inp-dual-laser-thz",
		name: "InP dual-laser circuit for terahertz generation (reconstruction)",
		description:
			"Two tunable lasers, four couplers, two loops, two amplifiers, 24 pads with every lead traced",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Lee et al., Optics Express 2022, chip photograph Fig. 1(a) and Table 2",
		details:
			'Hierarchical gdsfactory reconstruction from the chip photograph (Fig. 1(a)), the printed schematic (Fig. 1(b)), the grating table (Table 2) and the values stated in Lee et al. 2022: two tunable lasers with sampled gratings, four 2 x 2 couplers joined by two loops, two thermo-optic phase modulators, two amplifiers, two spot-size converters, four photodiodes, 24 pads with 24 leads. Pads, leads, contacts, strips, trenches and guide courses are measured on the photograph. As stated: number, length and period of the grating bursts, 400 um of quantum wells in the gain sections, 7 degree converters. A 200 um radius is stated for the guide from coupler 3 to coupler 1; taken here as the tightest point of an eased bend, and used for the guide from coupler 2 to coupler 4 as well (assumed by likeness). A plain circle through the photographed bends reads 227 to 244 um, +-15 um. Inferred, not stated in the paper: the green strips on the lasers are heaters like those of the phase modulators; the contact on the ridge is the p side and the one beside it the ground side; the yellow-green fields, and the dark fields where leads cross a guide, are insulating film under metal that runs on in one piece; the dark bars at the photodiodes are their absorbers; the framed field at the inner end of each converter belongs to it. Estimated or assumed: openings through the film under the two contacts of each gain section and amplifier, which the photograph does not resolve; guide width 2 um, ridge width 2.5 um, coupler width 12 um and port places (the length of 203 um is measured), 400 um of quantum wells in the amplifiers as well, the taper of the butt joints, the easing of all bends, the radius of the two 7 degree bends, the exact edges of the contacts and the lead width of 21 um. The small loop bends, for which the paper gives no radius, are drawn as measured, 141 to 149 um at their tightest point. The phase sections are drawn as measured, 155 and 156 um between the centres of their two leads and about 134 um free between them; the paper states 120 um. The grating sections are drawn as measured too: 481 and 753 um (laser 1) and 497 and 788 um (laser 2) between the centres of their leads, against 500 and 800 um stated; these lengths agree with the burst periods of Table 2. Not drawn: the single teeth inside a grating burst, because their period is not stated; any change of width along the spot-size converters, because the paper gives no taper: they are guides of constant width; any lead to the four photodiodes, because none is visible and the paper calls them absorbers only; a faint line round each laser and amplifier; the recesses seen in the contact fields. The lettering is placed as measured in another font. One photograph pixel is 7 um, so everything below that size is an estimate. Source: M.-H. Lee, S. Nellen, F. Soares, M. Moehrle, W. Rehbein, M. Baier, B. Globisch and M. Schell, "Photonic integrated circuit with sampled grating lasers fabricated on a generic foundry platform for broadband terahertz generation", Opt. Express 30(12), 20149 (2022), https://doi.org/10.1364/OE.454296. Layout: 101 cells, 116 components, 106 connections. Platform: Fraunhofer HHI generic InP foundry: InGaAsP ridge guides in lasers and amplifiers, deeply etched guides elsewhere, tapered butt joints between them, Fe-doped InP substrate. Scale: 6.855 um/px. No scale bar and no stated chip size. From the burst periods of the four laser gratings (93.9, 106, 97.5 and 110.1 um), seen as faint ticks on the heater strips; range 6.82-6.90. It puts the 24 pads on a 150 um pitch. The stated bend radius of 200 um does not fit a plain circle at this scale (227-244 um measured); an eased bend with 200 um at its tightest point does. Die: As drawn. Width between the two visible chip edges, equal to the outline in the GDS: the measured size, turned level (the photograph is tilted by 0.12 degrees). The height is the frame of the photograph: the upper and lower chip edges are not shown, so the chip is at least this high and its real height is not known',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=lee2022-inp-dual-laser-thz",
		license:
			"derived reconstruction, educational use; source figure (c) 2022 Optica Publishing Group under the terms of the Optica Open Access Publishing Agreement",
		url: `${EXAMPLES_BASE_URL}/lee2022-inp-dual-laser-thz_layout_20261231.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/lee2022-inp-dual-laser-thz_layout_20261231.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/lee2022-inp-dual-laser-thz_layout_20261231.lyp`,
		fileSizeMB: 0.27,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/lee2022-inp-dual-laser-thz.png`,
	},

	{
		id: "rhee2020-si-64ch-opa",
		name: "64-channel silicon optical phased array (reconstruction)",
		description:
			"63 splitters, 64 p-i-n phase shifters, 64 equal feeding lines, tunable grating radiators, 67 pads",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Rhee et al., IEEE PTL 2020, chip photograph Fig. 2, and stated dimensions",
		details:
			'Hierarchical gdsfactory reconstruction from the chip photograph (Fig. 2) and the stated design values: input coupler, 63 splitters of 1 x 2 in six stages, 64 p-i-n phase shifters, 64 feeding lines and 64 grating radiators with n-i-n heaters. The pads, counted on the photograph, serve every device: 64 signal pads and one shared return in two rows, and two large pads for the radiator heaters. Measured on the photograph: pads, all 64 signal leads, the common return line, the phase shifters with their length of about 0.92 mm, which the paper does not state, and the levels of the splitters and feeding lines. The feeding lines are drawn as 64 separate guides in channel order, all 3.04 mm long, as the paper says that all paths are equal. No die edge is visible; the outline is the frame of the photograph, which was corrected for lens distortion. Inferred from two other chips of the same group (G. Kang et al., IEEE Photon. Technol. Lett. 31(21), 1685 (2019), doi:10.1109/lpt.2019.2939550, and J. Yoon et al., Opt. Express 31(6), 9935 (2023), doi:10.1364/oe.481229): the form of the phase shifters, with the signal metal on the right and the return on the left; the p-doped side on the signal metal, not stated for this chip; the path of the return along the first phase shifter to the common line; the place of the splitters, 34 um above their arms; the doped strips and bars that heat the radiators; and the 1 um width of the gratings. Also inferred: one level of metal, as no two leads cross, and the 2 um pitch of the feeding lines inside their bundles, which the paper states for the radiators only, and the place of each guide in its bundle, from the channel order. Which of the two heater pads is grounded is not stated. Assumed: the input coupler (a standard straight grating with a long taper, its teeth are not resolved), the splitter size, the guide width of 0.5 um, the contact openings between metal and doped silicon, the bend radii (10.5 to 16.5 um), and the period and duty cycle of the radiators. Estimated: the width of the leads, 10 um, and of the metal bar at the start of the radiators, about 16 um. A faint violet tint around the array, use not known, is not drawn. Source: H.-W. Rhee, J.-B. You, H. Yoon, K. Han, M. Kim, B. G. Lee, S.-C. Kim and H.-H. Park, "32 Gbps Data Transmission With 2D Beam-Steering Using a Silicon Optical Phased Array", IEEE Photonics Technology Letters 32(13), 803-806 (2020), https://doi.org/10.1109/lpt.2020.2998162. Layout: 271 cells, 518 components, 706 connections. Platform: Silicon photonics with p-i-n phase shifters and n-i-n heated gratings, drawn with one level of metal. Scale: 4.01 um/px. On a copy of the photograph corrected for lens distortion and enlarged twofold (the printed picture has about 8.0 um per px). The central value rests on an assumed 90 um distance of the phase shifters; the printed 1 mm bar, the stated 300 um radiators and their 2 um pitch agree; range 3.95-4.10. Die: Frame of the photograph, not the die. No die edge is visible on the photograph and the paper states no die size',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=rhee2020-si-64ch-opa",
		license: "derived reconstruction, educational use; source figure (c) 2020 IEEE",
		url: `${EXAMPLES_BASE_URL}/rhee2020-si-64ch-opa_layout_20261230.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/rhee2020-si-64ch-opa_layout_20261230.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/rhee2020-si-64ch-opa_layout_20261230.lyp`,
		fileSizeMB: 2.46,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/rhee2020-si-64ch-opa.png`,
	},

	{
		id: "wang2017e-si-delay-line",
		name: "Silicon tunable delay line, seven switched stages and two rings (reconstruction)",
		description: "Eight switches, seven delay loops of 10 to 640 ps, two rings, 62 heaters",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Wang et al., Optica 2017, mask drawing Fig. 2(a), and stated dimensions",
		details:
			'Hierarchical gdsfactory reconstruction from the mask drawing (Fig. 2(a), p.3). Light enters at port 1, or at port 2 past two rings, and runs through eight switches with seven stages between them; each stage leads it over a short path or over a delay loop of 10 to 640 ps. Every path has an attenuator and every stage a test port. The phase shifters are titanium nitride heaters, not diodes: 62 heaters on 62 pads, with one shared ground per die edge. The extra length of each stage comes from the drawing and was not fitted: 1.14 to 75.3 mm, doubling from stage to stage. Measured on the mask drawing: the places of guides, heaters, leads and pads, the spacing of the interferometer arms and of the delay loops. Stated in the paper: guide widths 1 and 2.5 um, heater width 5 um, ring radius 25 um with 3 um coupling length and 0.2 um gap, grating coupler pitch 127 um. Inferred: the shared grounds, the use of the two outer coupler pairs for alignment, the dotted rectangle as die outline, and the course of two metal leads inside merged bundles (from the pad count and their visible ends). Assumed: bodies of the multimode couplers and splitters, gap and length of the power taps, taper length, contact holes, pad openings, bend shape, 5 um between ground frame and leads, overlap of the heater tabs with the metal, clearance of the air trenches, the 3 um between neighbouring metal lines (lines moved by up to about 10 um for it), standard gdsfactory grating couplers (teeth not resolved). The bodies of the couplers (55 x 4.5 um) and splitters (23 x 6 um) are chosen for even splitting by a mode calculation. The paper states an active arm length of 625 um; it is taken as the straight arm between the bends (inferred). The heater on it is drawn as on the mask drawing, about 495 um long. The half turns of the delay loops (24.8 um, because the runs are drawn 50 um apart), one half turn of the guide to output port 4 (25.7 um) and the open ends of the taps (20 um) are tighter than the 30 um the paper names for its earlier work. Left out: the test structures of the chip photograph, which the mask drawing does not show. Source: X. Wang, L. Zhou, R. Li, J. Xie, L. Lu, K. Wu and J. Chen, "Continuously tunable ultra-thin silicon waveguide optical delay line", Optica 4(5), 507 (2017), https://doi.org/10.1364/OPTICA.4.000507. Layout: 190 cells, 358 components, 457 connections. Platform: Silicon on insulator, 220 nm film thinned to 60 nm, titanium nitride heaters, one aluminium level (stated). Scale: 7.79 um/px. Range 7.75-7.84, from the stated 127 um pitch of the grating couplers; the stated chip width agrees. The printed drawing holds 1.58 px (12 um) too much in x right of the seventh coupler; this is taken out in the layout. Die: Dotted outline of the mask drawing; the paper states 5.4 x 5.3 mm.',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=wang2017e-si-delay-line",
		license:
			"derived reconstruction, educational use; source figure (c) 2017 Optical Society of America",
		url: `${EXAMPLES_BASE_URL}/wang2017e-si-delay-line_layout_20270101.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/wang2017e-si-delay-line_layout_20270101.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/wang2017e-si-delay-line_layout_20270101.lyp`,
		fileSizeMB: 0.6,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/wang2017e-si-delay-line.png`,
	},

	{
		id: "wang2023m-si-mwp-filter",
		name: "Silicon microwave photonic filter with eight delay spirals (reconstruction)",
		description:
			"Travelling-wave modulator with GSGSG pads, nine ring filters, eight 60 ps delay spirals",
		category: "photonics",
		source: "other",
		attribution: "Reconstructed from Wang et al., OFC 2023, Fig. 2(a), and Shu et al., Nature 2022",
		details:
			"Hierarchical gdsfactory reconstruction from the die photograph (Fig. 2(a)) and the second print of the same photograph with its cell close-ups in Shu et al., Nature 605, 457 (2022). No close-up shows this circuit itself: line cross-section, ring heater, spiral turns and the sizes of the metal fill squares come from close-ups of other circuits of the same group. A Mach-Zehnder modulator with a travelling-wave line of about 2 mm (measured on the photograph; the 3 mm stated in the paper belong to its data link chip) and five probe pads (ground, signal, ground, signal, ground) at each end (which end is driven is not stated) feeds a row of add-drop rings; between two rings the drop guide runs through a delay spiral. The conference print is a mirror image of the Nature print, and the layout has the hand of the Nature print, so it appears turned over against the picture shown here. The die has nine rings, nine leads and nine pads for eight spirals; the companion paper states an 8-channel array. All 12 d.c. pads are followed to their devices: nine ring heaters, two arm heaters, one common. The eight spirals are equal: outer radius 75 um as measured, length 4.28 mm for 60 ps at an assumed group index of 4.2, turns and pitch (3.85 um) inferred from a similar spiral on a close-up. 60 ps is the companion paper's value for the delay line; as drawn, neighbouring channels are 67.3 ps apart with the links (passband spacing 14.9 GHz). The companion's Fig. 4(c) shows about 17.1 GHz (58.5 ps), so the stated 60 ps may include the links, or the group index is lower than the assumed 4.2. Inferred: guides below the white lines that the authors drew over the photograph, the splitter below a probe pad, the TiN strips on the modulator arms, the join of the nine straps with the three ground conductors, the slab beside the rib guides. Estimated: ring radius 9.2 um and gap 0.2 um, since the heater hides the ring. Assumed: guide width 0.5 um, metal levels, contact windows of heaters and straps, type of splitter and combiner. The modulator line is a T-rail line: unbroken rails carry the microwave, and 200 separate T-shaped electrodes per side, each on one narrow stem, reach from the rail to the junction. That it is a T-rail line is the owner's reading of 2026-12-30; neither the photograph nor the close-up resolves the T's. Arrangement as in Gong et al., OFC 2026, paper W1A.2, p.1 Fig. 1(a). Period 10 um, caps 8 x 1 um and stems 1 um wide are assumed: scaled to the measured 8.5 um gap, not values of any paper. Also assumed there: contacts, the extent of the doping and which side is p and which n (drawn: n below each signal conductor, p below the centre ground, so opposite signals drive the arms in push-pull). The grating couplers are standard gdsfactory couplers, because their teeth are not resolved. Left out: the neighbouring circuit under the tinted box and its parts at the edges, the dark line along the middle of each ground strap, and the fine fill squares seen only on a close-up; the drop guide left of the first ring ends open, as nothing is seen there. Source: X. Wang, B. Shen, H. Shu, L. Chang, Y. Tao, W. Xie, J. E. Bowers, \"Integrated Comb-Driven Silicon Photonics\", Optical Fiber Communication Conference (OFC), paper Th1A.1 (2023), https://doi.org/10.1364/ofc.2023.th1a.1. Layout: 99 cells, 125 components, 155 connections. Platform: Silicon on insulator, 220 nm silicon on 2 um buried oxide, TiN heaters; CompoundTek, 90 nm lithography (stated in the companion paper, Shu et al., Nature 2022); two metal levels assumed from the photograph. Scale: 2.17 um/px. Range 2.13-2.20. The centre rests on two assumed pitches, 100 um for the pads and 250 um for the ground straps; the two printed scale bars give 2.133 and 2.188 and do not agree with each other. Die: Photographed part, not the die; the die goes on below the lower picture edge with another circuit",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=wang2023m-si-mwp-filter",
		license:
			"derived reconstruction, educational use; source figure (c) Optica Publishing Group 2023",
		url: `${EXAMPLES_BASE_URL}/wang2023m-si-mwp-filter_layout_20261230r2.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/wang2023m-si-mwp-filter_layout_20261230r2.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/wang2023m-si-mwp-filter_layout_20261230r2.lyp`,
		fileSizeMB: 0.74,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/wang2023m-si-mwp-filter.png`,
	},

	{
		id: "ma2015-si-pi-wdm-rx",
		name: "Polarization-insensitive 4-channel WDM receiver on silicon (reconstruction)",
		description:
			"WDM receiver: polarization splitter-rotator, two mirrored interferometer demultiplexers, four two-sided germanium photodetectors",
		category: "photonics",
		source: "other",
		attribution: "Reconstructed from Ma et al., Opt. Express 2015, Fig. 3(b) (figure (C) OSA)",
		details:
			"Hierarchical gdsfactory reconstruction from the die micrograph (Fig. 3(b)), the block diagram (Fig. 3(a)), the splitter-rotator layout plot (Fig. 2(a)) and the design values stated in Ma et al. 2015: edge coupler, 45 degree polarization splitter-rotator, two mirrored demultiplexers of three unbalanced interferometers each with 24 thermal tuners, eight channel guides to four two-sided germanium photodetectors, 36 probe pads and 12 high-frequency pads with their leads, ground planes and peaking inductors. Photodetector and inductor dimensions follow the group's paper on that cell (Novack et al. 2013), the tuner cross-section the one the paper calls similar (Harris et al. 2014). Inferred from the micrograph: the shape of the arm delays (only the fill-free zones around them are visible; length difference from the channel spacing), the guides where metal covers them, and the six monitor photodetectors on tap couplers, which show contacts, leads and pads on the micrograph but are not mentioned in the paper. Assumed: gap and length of the couplers and taps. Metal fill tiles are not drawn (not resolved). Source: Y. Ma, Y. Liu, H. Guan, A. Gazman, Q. Li, R. Ding, Y. Li, K. Bergman, T. Baehr-Jones and M. Hochberg, \"Symmetrical polarization splitter/rotator design and application in a polarization insensitive WDM receiver\", Opt. Express 23(12), 16052-16062 (2015), doi:10.1364/OE.23.016052. Layout: 130 cells, 217 components, 254 connections. Platform: Silicon-on-insulator, 220 nm silicon, 500 nm wide channel waveguides, 248 nm lithography CMOS-compatible process on 8-inch wafers (OpSIS-IME multi-project wafer run), germanium photodetectors, two metal layers. Scale: 4.05 um/px. From the 100 um pad pitch of the photodetector cell, which is the cell of the group's earlier paper (Novack et al., Opt. Express 21(23), 28387 (2013), p.3): 24.66 px. The distance from photodetector to pads in the same cell (203 um over 50.1 px), the stated 2.4 mm footprint (590 px, 4.07 um/px) and the tuner pad pitch (24.70 px, if also 100 um) agree; range 4.03-4.08. The 300 um bar printed on the figure is 71 px long (4.23 um/px), 4 percent off, and is not used. Die: Stated receiver footprint 2.4 x 2.4 mm2 (p.6); the frame of the micrograph is drawn at 2390 x 2390 um",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=ma2015-si-pi-wdm-rx",
		license: "derived reconstruction, educational use; source figure (C) 2015 OSA",
		url: `${EXAMPLES_BASE_URL}/ma2015-si-pi-wdm-rx_layout_20261220.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/ma2015-si-pi-wdm-rx_layout_20261220.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/ma2015-si-pi-wdm-rx_layout_20261220.lyp`,
		fileSizeMB: 0.6,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/ma2015-si-pi-wdm-rx.png`,
	},

	{
		id: "murakowski2024-si-awg",
		name: "Silicon 127-arm AWG, 1 GHz class (reconstruction)",
		description: "Silicon AWG spectrometer die: 127 spiral delay arms, 2 star couplers, 51 outputs",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Murakowski et al., IEEE JSTARS 2024 (CC BY 4.0); logos: owners' trademarks",
		details:
			"Hierarchical gdsfactory reconstruction from the die picture (Fig. 8) and design values of Murakowski et al., IEEE JSTARS 17, 16100 (2024), doi:10.1109/JSTARS.2024.3452033 (source figure CC BY 4.0). Logos are trademarks of their owners, drawn as they appear on the pictured die; no endorsement implied",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=murakowski2024-si-awg",
		license: "derived reconstruction, educational use; source figure CC BY 4.0",
		url: `${EXAMPLES_BASE_URL}/murakowski2024-si-awg_layout_20261210r4.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/murakowski2024-si-awg_layout_20261210r4.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/murakowski2024-si-awg_layout_20261210r4.lyp`,
		fileSizeMB: 15.17,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/murakowski2024-si-awg.png`,
	},

	{
		id: "poet-100g-cwdm4-tx",
		name: "POET 100G CWDM4 transmit optical engine (reconstruction)",
		description:
			"Transmit engine on the POET interposer: 4 flip-chip DFB lasers, monitor taps, AWG multiplexer",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from a Super Photonics Xiamen product picture; dimensions partly assumed",
		details:
			'Hierarchical gdsfactory reconstruction from one Super Photonics Xiamen (POET and Sanan joint venture) product picture, as reposted in "This week\'s outside five sigma (#32)", outside5sigma.com, 2025-02-02; no source paper. Content (four flip-chipped CWDM DFB lasers, monitor photodiodes, an integrated multiplexer) from Compound Semiconductor 2021, "POET samples 100G and 200G CWDM4 Optical Interposer-based engines"; four monitor photodiodes and taps for power monitoring from Semiconductor Today 2020. CWDM: coarse wavelength-division multiplexing; DFB: distributed-feedback laser; AWG: arrayed waveguide grating. Drawn: four lanes, each a laser die outline with its contact pads and bond wire, a tap, a drop to a flip-chip monitor photodiode and a through branch into a six-guide bundle; the AWG multiplexer (two star couplers and an arm band) to a tilted edge port; a test input, an alignment guide from the left edge to the right edge, two edge devices, drive pads, the common comb and trace, photodiode traces to five bottom pads, bumps, field pads, trenches, dark windows over the star couplers and the CC5 mark; 110 cells, 92 components, 84 connections. Measured on the picture: laser and photodiode die outlines, lane guides, taps, drops, the through-branch bundle, AWG stars and arm band, test input, alignment guide, edge ports, pads, bond wires, traces, bumps and field features. The picture is squeezed vertically (round bumps image about 0.78 as tall as wide), so it is stretched 1.266x vertically before reading. Scale: no scale bar and no stated die size; 11.1 um/px (10.8-11.3) from the four right-edge ports read as a 250 um fiber-array pitch (assumed standard); a 200 um bump grid and 250 um pads agree; built die 9.3 x 3.2 mm. Assumed (not stated, not resolved at about 11 um per pixel): waveguide (0.5 um), tap (drawn as a Y-branch), AWG (24 arms) and edge coupler dimensions. Not drawn: the laser and photodiode active regions under the flip-chip dies; the leads from the comb and drive pads to the lasers and from the photodiodes\' common bumps to the common trace, hidden by the fill or the dies (kept in the layout-vs-schematic manifest as withheld leads); the checkerboard fill and illegible text. Lane wavelength order not resolved',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=poet-100g-cwdm4-tx",
		license: "derived reconstruction, educational use",
		url: `${EXAMPLES_BASE_URL}/poet-100g-cwdm4-tx_layout_20261220.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/poet-100g-cwdm4-tx_layout_20261220.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/poet-100g-cwdm4-tx_layout_20261220.lyp`,
		fileSizeMB: 0.29,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/poet-100g-cwdm4-tx.png`,
	},

	{
		id: "poet-1p6t-2xfr4-rx",
		name: "POET 1.6T 2xFR4 receive optical engine (reconstruction)",
		description:
			"Two wavelength demultiplexers, eight photodiode lanes, two four-lane amplifiers, 50 pads",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from the POET Technologies product picture; dimensions partly assumed",
		details:
			"Hierarchical gdsfactory reconstruction from the POET Technologies product picture, with the guides in the fill and the contacts under the chips read on a mask picture of the same receiver. Two demultiplexers (waveguide gratings), two bars of four photodiodes, two amplifiers of four lanes, six edge couplers and 50 pads: 16 high-speed output pads in eight pairs, 10 ground pads, 20 control pads, and a double pad at both ends of the supply bus and of the ground bus. The upper demultiplexer feeds the upper photodiode bar, the lower one the lower bar. Each demultiplexer has seven output guides: four go to the photodiodes, two end after a short way and one runs on beside the lanes toward the amplifier. Which photodiode gets which wavelength is not stated by any source and not claimed. Of the six couplers, five at the right and one at the left edge, two are the inputs of the demultiplexers, two are the ends of one long loop around a round disc, and two are the ends of a guide that runs through the die from edge to edge. Inferred: which bus is supply and which is ground, the lines where they run under strips, buses and chips, the places for capacitors, the left part of the guide that runs from edge to edge, the ends of the two long output guides under the amplifiers, the joints of the ground strips with the ground area, that the amplifiers supply the bias of the photodiodes, that the round disc is a filled film. Assumed: guide width and index, number, order and centre wavelength of the grating arms, contact sizes. Left open in the layout: four contacts on the lower side of each amplifier, a group of three on one piece of metal and a single one. The mask picture shows them cut off from ground and supply; no lead is visible and their use is not known. Not known either: the purpose of the disc. Not drawn: the circuits inside the chips, a dark line beside one ground strip and bright spots between round contacts, which the pictures do not explain. Source: Vendor product picture, POET Teralight page, https://www.poet-technologies.com/products/poet-teralight. Rebuilt from the POET Technologies product picture of the 2xFR4 receiver on the POET Teralight product page. No paper describes this die. The guides in the fill and the contacts under the chips are read on a mask picture of the same receiver in the POET Technologies investor presentation of 2024 (fourth quarter); that picture shows an earlier revision, its lettering differs. This is the 1.6T receiver with two amplifiers of four lanes each, not to be confused with the 800G receiver of the same maker, which is a separate entry. Layout: 152 cells, 161 components, 172 connections. Platform: POET Optical Interposer: SiON waveguides and metal layers on a silicon interposer, with flip-chip photodiodes and amplifiers. Scale: 11.34 um/px. No scale bar and no stated size. Left edge pads, control pads and photodiode lanes repeat every 17.64, 13.22 and 44.08 px; taken as the standard values 200, 150 and 500 um they agree on 11.34 um per px. The guides at the right edge, 22.11 px apart and taken as 250 um, give 11.31. Range 11.1-11.4. Die: Die inside its frame line, 1100 x 470.5 px; the photograph is cut 2 px inside the upper frame line, which is read on the mask picture. The size is not stated by the source. The mask picture shows a frame of about 0.15 mm outside this line, which is not drawn",
		sourceUrl: "https://www.poet-technologies.com/products/poet-teralight",
		license:
			"derived reconstruction, educational use; source picture (C) POET Technologies Inc. | All Rights Reserved",
		url: `${EXAMPLES_BASE_URL}/poet-1p6t-2xfr4-rx_layout_20261223.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/poet-1p6t-2xfr4-rx_layout_20261223.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/poet-1p6t-2xfr4-rx_layout_20261223.lyp`,
		fileSizeMB: 0.96,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/poet-1p6t-2xfr4-rx.png`,
	},

	{
		id: "poet-1p6t-2xfr4-tx",
		name: "POET 1.6T 2xFR4 transmit optical engine (reconstruction)",
		description:
			"Four dual-output laser chips, eight drivers, two multiplexers, a test multiplexer, 89 pads",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from the POET Technologies product picture and Mo et al., ECOC 2025",
		details:
			'Hierarchical gdsfactory reconstruction from the POET Technologies product picture, with the guides below the metal and the contacts under the chips read on a mask picture of the same transmitter in the POET Technologies investor presentation of 2024 (fourth quarter), and the function from the paper. Four laser chips with two outputs each, eight drivers, eight monitors, a thermistor place, three waveguide gratings and 89 pads. Each of the 28 supply, monitor and ground lines runs from the upper to the lower long edge and has a pad on both; the 16 pads at the left end are the driver inputs. The upper output of each laser chip goes to one multiplexer, the lower output to the other. The drawing in the paper shows two gratings, one coupler at the lower edge and three at the right edge; the photographed chip has three gratings, five and four couplers, and the layout follows the photograph. The third grating has its own couplers at the lower edge and no laser, so it is drawn as a test multiplexer, beside a guide that runs from coupler to coupler (read as a reference guide, a name printed on the sister DR8 transmitter). The sources do not state its purpose. Ten short input guides and six outer output guides of the gratings end free, as on the photograph. Estimated: order and length step of the grating arms, chosen so that the four stated wavelengths fit. Inferred: the laser supplies, read as the two straps at the rear of each laser chip, which contact of each driver is the supply, the supply lines where they run under the ground area and the drivers, the short piece to the isolated supply pad beside each driver, where the photograph shows no metal, and three links between neighbouring drivers. One contact of each driver stands alone in a cut-out of the ground area; six of the eight show a lead, always at facing drivers, so these are drawn joined in pairs. The first and the last one show no lead and are drawn open; their use is not known. Assumed: the ground lines of the eight modulators, where no metal is seen on the photograph; four further contacts per driver, use not known, are drawn on the ground area; waveguide width, index, number of grating arms, tapers at the free ends, shape and place of the splitters for the monitors. The fill has ten bars per tile as counted in the diagonal tiles; the photograph is too coarse to confirm this for the other tiles. Not drawn: the letters of a line of mask text that is legible only in part (its outline is drawn), the photodiode chips of the monitors and the thermistor, which are not on the photograph, the small print at the right couplers and above the logo, which is not legible, and the ring at the die edge, which the photograph cuts off. Source: J. Mo and S. Venkatesan, "Hybrid Integrated 1.6T 2xFR4 Transmitter PIC using a CMOS based Optical Interposer", European Conference on Optical Communications (ECOC) 2025, https://doi.org/10.1109/ECOC66593.2025.11263191. Layout: 313 cells, 324 components, 341 connections. Platform: POET Optical Interposer: SiON waveguides and several metal layers on a silicon interposer, with flip-chip lasers and drivers. Scale: 10.27 um/px. Stated chip height (7.975 mm) over the die frame on a mask picture of the same chip, because the photograph is cut inside the die edge; the width of the frame and the visible length give the range 10.05-10.30. The pad spacings come out at 190 and 200 um. Die: Stated chip size (p.2). The photograph is cut slightly inside the die edge',
		sourceUrl: "https://doi.org/10.1109/ECOC66593.2025.11263191",
		license:
			"derived reconstruction, educational use; source picture (C) POET Technologies Inc. | All Rights Reserved",
		url: `${EXAMPLES_BASE_URL}/poet-1p6t-2xfr4-tx_layout_20261222.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/poet-1p6t-2xfr4-tx_layout_20261222.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/poet-1p6t-2xfr4-tx_layout_20261222.lyp`,
		fileSizeMB: 2.21,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/poet-1p6t-2xfr4-tx.png`,
	},

	{
		id: "poet-1p6t-dr8-tx",
		name: "POET 1.6T DR8 transmit optical engine (reconstruction)",
		description: "Four dual-output laser chips, eight drivers, eight output ports, 89 pads",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from the POET Technologies product picture; dimensions partly assumed",
		details:
			"Hierarchical gdsfactory reconstruction from the POET Technologies product picture, with the guides below the metal and the contacts under the chips checked on a mask picture; the places of most of these contacts come from the mask picture of the related 2xFR4 transmitter. Four laser chips with two outputs each, eight drivers, eight monitors, a thermistor place, twelve couplers at the right edge and 89 pads. Each of the 28 supply, monitor and ground lines runs from the upper to the lower edge and has a pad on both; the 16 pads at the left end are the driver inputs. Each laser output goes through a monitor splitter to its own port, OUTPUT00 to OUTPUT07 from top to bottom, without a crossing. Two more guides join the four ports printed LOOPBACK IN, LOOPBACK OUT, REFWG01 and REFWG02 and run around the lasers. Inferred: their way down the left side and along the lower edge and which of the four ends belong together, which contact of each driver is the supply, the supply lines where they run under the ground area and the drivers and the short piece to the isolated supply pad beside each driver, where the photograph shows no metal, three links between neighbouring drivers whose purpose is not stated, the thermistor. Assumed: the ground lines of the eight modulators (no metal is seen here on the photograph; they are drawn because each modulator needs a ground return, their way and metal level are not known); four further contacts per driver, use not known, are drawn on the ground area; waveguide width, splitter shape, and the way of the monitor branches behind the ground area. At the first and the last driver one contact shows no lead: these two contacts are left open in the layout, their use is not known. The faint fill between the bright fill is drawn where the photograph shows its direction and continued on the same grid beside the input lines; the number of bars per tile is an estimate. Source: Vendor product picture, POET Teralight, https://www.poet-technologies.com/products/poet-teralight. Rebuilt from the photograph of the 1.6T DR8 transmitter on the POET Teralight product page. The guides below the metal are also read on a mask picture in the POET Technologies investor presentation of 2024 (fourth quarter, p.12), an earlier drawing whose revision is not confirmed. No paper on this chip was found. The related 2xFR4 transmitter is described by J. Mo and S. Venkatesan, ECOC 2025, doi:10.1109/ECOC66593.2025.11263191; that paper is used only for the names of the shared parts and for one reading of the scale. Layout: 180 cells, 271 components, 271 connections. Platform: POET Optical Interposer; waveguide core and metal levels taken from the description of the related 2xFR4 transmitter. Scale: 10.5 um/px. No scale bar and no stated size; likely 10.28-10.56. Laser chips, drivers and supply pads shared with the 2xFR4 transmitter (stated size) give 10.28-10.56, the spacing of the twelve ports read as 250 um gives 10.48-10.54. Die: Not stated. Middle of the die frame on the mask picture, about 7.8-8.0 mm in both directions; the photograph is cut inside the die edge",
		sourceUrl: "https://www.poet-technologies.com/products/poet-teralight",
		license:
			"derived reconstruction, educational use; source picture (C) POET Technologies Inc. | All Rights Reserved",
		url: `${EXAMPLES_BASE_URL}/poet-1p6t-dr8-tx_layout_20261223.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/poet-1p6t-dr8-tx_layout_20261223.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/poet-1p6t-dr8-tx_layout_20261223.lyp`,
		fileSizeMB: 1.6,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/poet-1p6t-dr8-tx.png`,
	},

	{
		id: "poet-1p6t-dr8-rx",
		name: "POET 1.6T DR8 receive optical engine (reconstruction)",
		description:
			"Eight parallel receive lanes: edge couplers, photodiodes, two four-lane amplifiers, 50 pads",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from the POET Technologies product picture; dimensions partly assumed",
		details:
			"Hierarchical gdsfactory reconstruction from the POET Technologies product picture, with the contacts under the chips and the hidden part of one guide read on a mask picture of the same receiver. Ten edge couplers at the right edge, two bars of four photodiodes, two amplifiers of four lanes and 50 pads: 16 high-speed output pads in eight pairs, 10 ground pads, 20 control pads, and a double pad at both ends of the supply bus and of the ground bus. Couplers 2 to 9 each feed one photodiode, in the same order from top to bottom. Couplers 1 and 10 are the two ends of one long loop that runs under both amplifiers; its purpose is not stated, a loop for fibre alignment would look like this. Inferred: which bus is supply and which is ground, the lines where they run under strips, buses and chips, the places for capacitors, the corners and the level parts of the loop where metal hides them (its upright part is read on the mask picture), the ends of the guides under the photodiode bars, the joints of the ground strips with the ground area, that the amplifiers supply the bias of the photodiodes. The lanes are lettered CH0 to CH7 on the die; the digits 0 and 2 can be read, the others follow from the order. Assumed: the four pitches behind the scale, the waveguide material, guide width and contact sizes. Left open in the layout: four contacts on the lower side of each amplifier. A group of three sits on one piece of metal, separated from ground and supply by dark lines on the mask picture of this die wherever the metal between its contacts can be seen; under the contacts, at the left end, in the middle and at the right end, the picture hides the place; that it is isolated there too is inferred. The single one touches a ground contact and the group with its symbol on that picture, so the picture cannot show whether it is joined to them; that it is isolated is inferred from the same amplifier on the 1.6T 2xFR4 receiver. No lead is visible at any of them and their use is not known. Not drawn: the circuits inside the chips, the lettering above the ten couplers, which cannot be read at this resolution, and small red squares on the mask picture that the photograph does not show. Source: Vendor product picture, POET Teralight page, https://www.poet-technologies.com/products/poet-teralight. Rebuilt from the POET Technologies product picture of the DR8 receiver on the POET Teralight product page. No paper describes this die. The contacts under the chips and the hidden part of one guide are read on a mask picture of the same receiver in the POET Technologies investor presentation of 2024 (fourth quarter); that picture is earlier than the photograph and its revision is not stated. Unlike the 1.6T 2xFR4 receiver of the same maker, which splits two fibre inputs into four wavelengths each, this die has one fibre input per lane and no demultiplexer. Layout: 93 cells, 158 components, 158 connections. Platform: POET Optical Interposer: waveguides (assumed SiON, as on the transmitter of the same family) and metal layers on a silicon interposer, with flip-chip photodiodes and amplifiers. Scale: 11.39 um/px. No scale bar and no stated size. Left edge pads, control pads, photodiode lanes and couplers repeat every 17.57, 13.16, 43.88 and 21.95 px; assumed to be the standard values 200, 150, 500 and 250 um they agree on 11.38 to 11.40 um per px. Range 11.2-11.5 if these pitches are right. Die: Die inside its frame line, 539.2 x 466.6 px; the lower rim of the photograph is cut 2.6 px inside the frame line, which is read on the mask picture. The size is not stated by the source",
		sourceUrl: "https://www.poet-technologies.com/products/poet-teralight",
		license:
			"derived reconstruction, educational use; source picture (C) POET Technologies Inc. | All Rights Reserved",
		url: `${EXAMPLES_BASE_URL}/poet-1p6t-dr8-rx_layout_20261224.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/poet-1p6t-dr8-rx_layout_20261224.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/poet-1p6t-dr8-rx_layout_20261224.lyp`,
		fileSizeMB: 0.66,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/poet-1p6t-dr8-rx.png`,
	},

	{
		id: "poet-400g-fr4-tx",
		name: "POET 400G FR4 transmit optical engine (reconstruction)",
		description:
			"Transmit engine on the POET interposer: 4 laser sites, 6-input AWG multiplexer, tilted outputs",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from a Super Photonics Xiamen product picture; dimensions partly assumed",
		details:
			'Hierarchical gdsfactory reconstruction from one Super Photonics Xiamen (POET and Sanan joint venture) product picture, as reposted in "This week\'s outside five sigma (#32)", outside5sigma.com, 2025-02-02; no source paper. Function (400G FR4 transmitter with driver, monolithically integrated multiplexer) and the 11.5 x 4.5 mm size from the POET Infinity product page (read 2026-12-19). FR4: 400GBASE-FR4, four wavelength lanes; AWG: arrayed waveguide grating; GSG: ground-signal-ground. Laser type: the picture is read as four electro-absorption modulated lasers (EML), while Lightwave 2022 ("POET Technologies chooses Lumentum for high-speed DMLs") reports directly modulated lasers for these engines; the two disagree, and only the die footprints are drawn. Drawn: four laser sites (laser die, monitor photodiode, gold square, wire-bond array, bond pad with wire loops), four GSG high-speed lines at the left edge, lane waveguides into a six-line fan to the AWG input star (four lanes, a loopback and a second additional input), AWG stars and arm band, the loopback around the round field, three output curves, four tilted edge couplers, the gold bus and bias lines with their via staircase, the via column and rail, ten right fan-out traces, pads, bumps and marks; 183 cells, 97 components, 62 connections. Measured on the picture: the laser sites, the high-speed lines, AWG stars and arm band, the lane bundle and six-line fan, loopback ring, output curves, tilted edge couplers, the gold bus and bias lines, the right fan-out traces, pads, bumps and marks. Inferred: the lane waveguides under the gold field and the output starts, drawn where their visible ends fix them. Scale: no scale bar; 13.31 um/px (13.24-13.39) from the stated 11.5 mm length over the die; the stated 4.5 mm height gives 11.12-11.42 um/px, 18 % lower, and the picture is not squeezed (the round field images as a circle within 0.6 %), so one scale cannot fit both stated sides; the stated size may belong to another revision or package, so the scale is unconfirmed (11.12-13.39 um/px); built die 11.5 x 5.3 mm. Assumed (not stated, not resolved at about 13 um per pixel): waveguide (0.5 um), AWG (24 arms) and coupler dimensions; the AWG matches the measured stars and band, not a phase design. Not drawn: the driver (stated, not identified on the picture), the signal paths under the gold squares, the left half of the fan-out step zone and three short joins, two small gold loops of unresolved role, the faint ring below the round field and the fill pattern. Lane wavelength order not resolved',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=poet-400g-fr4-tx",
		license: "derived reconstruction, educational use",
		url: `${EXAMPLES_BASE_URL}/poet-400g-fr4-tx_layout_20261220.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/poet-400g-fr4-tx_layout_20261220.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/poet-400g-fr4-tx_layout_20261220.lyp`,
		fileSizeMB: 0.26,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/poet-400g-fr4-tx.png`,
	},

	{
		id: "poet-800g-2xfr4-rx",
		name: "POET 800G 2x400G-FR4 receive optical engine (reconstruction)",
		description:
			"Receive engine on the POET interposer: 2 AWG demultiplexers, 8 photodiode lanes, octal TIA",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from a Super Photonics Xiamen product picture; dimensions partly assumed",
		details:
			"Hierarchical gdsfactory reconstruction from the Super Photonics Xiamen product picture (no source paper); counts and chiplet size from Lightwave 2023. Die outlines, AWG stars and arm arches, lane tracks, couplers, loopbacks, pads, the TIA's eight input and eight output line pairs (photodiode die to TIA, TIA to edge pads), alignment crosses and features measured on the picture; waveguide, AWG and coupler dimensions assumed (not stated, not resolved at about 15 um per pixel); the photodiodes under the flip-chip die, the fill pattern and illegible text are not drawn",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=poet-800g-2xfr4-rx",
		license: "derived reconstruction, educational use",
		url: `${EXAMPLES_BASE_URL}/poet-800g-2xfr4-rx_layout_20261212.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/poet-800g-2xfr4-rx_layout_20261212.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/poet-800g-2xfr4-rx_layout_20261212.lyp`,
		fileSizeMB: 0.46,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/poet-800g-2xfr4-rx.png`,
	},

	{
		id: "ribeiro2020-si-1x16-splitter-tree",
		name: "Silicon 1 x 16 splitter tree with row-column heater wiring (reconstruction)",
		description:
			"15 thermo-optic interferometers in four stages, 16 outputs; 30 heater ends on 8 pads",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Ribeiro et al., JSTQE 2020, printed mask layout Fig. 4(a) (CC BY 4.0)",
		details:
			'Hierarchical gdsfactory reconstruction from the printed mask layout (Fig. 4(a)), the close-up of one interferometer (Fig. 4(b)), the circuit and heater matrix (Fig. 2) and the text: 15 interferometers in four stages, 32 grating couplers, 30 couplers of 2 x 2, 15 heated arms with eight diode stripes each, 5 driver channels on the first metal, 3 control lines on the second and 8 pads. Every heater end reaches the driver channel and the control line that Fig. 2(b) gives it, 30 of 30. The guide passes the heater three times, and the reference arm below has the same shape. Bends are drawn nearly circular, as the figure shows them. Wiring lines are 10 um wide as stated. The pink areas around the guides are not named in the figure; they are read as the area cleared of silicon, in line with the full etch of the 220 nm layer that the paper states. The boxes drawn around the grating couplers follow the figure; their purpose is not named in the paper. The 2 x 2 couplers have the outline of the figure; the paper does not give their inner design, and our simplified two-dimensional calculation of this outline alone does not give an equal split. Which end of a stripe is p-doped is inferred from the drive voltages and Fig. 2(b); one sentence on p.3 says the opposite. Assumed: the vias between the two metals at the 15 control line landings and the contacts on the heater stripes, neither of which the figure shows; period and fill of the grating lines, which it shows as a plain area; the openings in the pads; and the outline, which is a drawing window. Source: A. Ribeiro, S. Declercq, U. Khan, M. Wang, L. Van Iseghem and W. Bogaerts, "Column-Row Addressing of Thermo-Optic Phase Shifters for Controlling Large Silicon Photonic Circuits", IEEE Journal of Selected Topics in Quantum Electronics 26(5), 6100708 (2020), https://doi.org/10.1109/JSTQE.2020.2975669. Layout: 117 cells, 184 components, 190 connections. Platform: imec iSiPP50G, 220 nm silicon-on-insulator, doped silicon heaters with diodes, two metal levels. Scale: 0.8125 um/px. From the stated 50 um spacing of the 16 output couplers (61.54 px); range 0.804-0.821. The stated 10 um wide wiring lines do not fit it: they measure 8.9 um on the close-up (Fig. 4(b)). The stated width is drawn. Die: Assumed drawing window around the circuit, not a chip edge. The mask layout shows no edge and the paper states no chip size; the chip holds other circuits, which are left out',
		sourceUrl:
			"https://outside5sigma.com/photonics-atlas/chips?id=ribeiro2020-si-1x16-splitter-tree",
		license: "derived reconstruction, educational use; source figures CC BY 4.0",
		url: `${EXAMPLES_BASE_URL}/ribeiro2020-si-1x16-splitter-tree_layout_20261228.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/ribeiro2020-si-1x16-splitter-tree_layout_20261228.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/ribeiro2020-si-1x16-splitter-tree_layout_20261228.lyp`,
		fileSizeMB: 0.47,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/ribeiro2020-si-1x16-splitter-tree.png`,
	},

	{
		id: "rizzo2023-kerr-dwdm-rx",
		name: "Kerr comb-driven 32-channel DWDM silicon photonic receiver (reconstruction)",
		description:
			"Silicon DWDM receiver: 32 microring filter-photodiode lanes behind a two-stage de-interleaver",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Rizzo et al., Nat. Photon. 2023 (CC BY 4.0); logos: owners' trademarks",
		details:
			"Hierarchical gdsfactory reconstruction from the full-die microscope image (Fig. 6a), its insets and the design values of Rizzo et al., Nature Photonics 17, 781-790 (2023), doi:10.1038/s41566-023-01244-7 (source figure CC BY 4.0). All 32 filter-photodiode lanes connected from the input coupler through both de-interleaver stages to their probe pads; d.c. traces, bus monitors, loopback, pads and fill measured on the picture; microring filter, photodiode, monitor splitter tree and comb heaters drawn from the insets; coupler gaps, heater material and the metal stack assumed; the ring of each de-interleaver stage with its heater and the logo emblems not drawn. Logos are trademarks of their owners, drawn as plain text where they appear on the pictured die; no endorsement implied",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=rizzo2023-kerr-dwdm-rx",
		license: "derived reconstruction, educational use; source figure CC BY 4.0",
		url: `${EXAMPLES_BASE_URL}/rizzo2023-kerr-dwdm-rx_layout_20261212.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/rizzo2023-kerr-dwdm-rx_layout_20261212.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/rizzo2023-kerr-dwdm-rx_layout_20261212.lyp`,
		fileSizeMB: 3.17,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/rizzo2023-kerr-dwdm-rx.png`,
	},

	{
		id: "rizzo2023-kerr-dwdm-tx",
		name: "DWDM transmitter with 32 microdisk modulators, Kerr comb-driven (reconstruction)",
		description:
			"Silicon DWDM transmitter: 32 microdisk modulators between two-stage de-interleavers and interleavers",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Rizzo et al., Nat. Photon. 2023 (CC BY 4.0); logo: owner's trademark",
		details:
			"Hierarchical gdsfactory reconstruction from the full-die microscope image of the transmitter (Fig. 3d), its six close-ups and the design values stated in Rizzo et al., Nature Photonics 17, 781-790 (2023), doi:10.1038/s41566-023-01244-7 (source figure CC BY 4.0); the receiver chip of the same link is a separate example. Drawn: all 32 microdisk modulator lanes in four banks of eight, connected from the input coupler through both de-interleaver stages, the four buses, the loops around the left side and both interleaver stages to the output coupler; 6 (de)interleaver cells with 12 phase shifters, 8 edge couplers (one input, one output, six ancillary), 86 d.c. traces, 64 RF probe pads and 88 d.c. pads; 223 cells, 422 components, 432 connections. The paper states 96 d.c. wirebonds, but both of its pictures show 88 pads, so 88 are drawn. Stated: die size 4.15 x 1.1 mm, waveguide width 480 nm. Only the right die edge is on the picture, so the layout covers the picture extent, 4131 x 1142 um. Scale: 2.718 um/px (2.704-2.730) from the stated 100 um pad pitch and 127 um edge-coupler pitch. Drawn from the close-ups: modulator, phase shifter, splitters, crossing and (de)interleaver cell. Fill: large squares at their measured positions, two finer classes at the measured pitch and size with their grid position estimated. Estimated: the gap between bus and disk (0.2-0.5 um). Assumed (not stated): heater course, 10 % tap couplers, edge-coupler tapers and the metal stack. Not drawn: the traces of modulator 3 in the third bank (none visible on the picture), the crown emblem of the logo, the p-n junctions and doping. The Columbia University logo is a trademark of its owner, drawn as plain text where it appears on the pictured die; no endorsement implied",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=rizzo2023-kerr-dwdm-tx",
		license: "derived reconstruction, educational use; source figure CC BY 4.0",
		url: `${EXAMPLES_BASE_URL}/rizzo2023-kerr-dwdm-tx_layout_20261216.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/rizzo2023-kerr-dwdm-tx_layout_20261216.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/rizzo2023-kerr-dwdm-tx_layout_20261216.lyp`,
		fileSizeMB: 2.59,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/rizzo2023-kerr-dwdm-tx.png`,
	},

	{
		id: "rombouts2024-inp-bs-switch",
		name: "O-band InP 4 x 4 SOA broadcast-and-select switch (reconstruction)",
		description: "InP 4 x 4 SOA broadcast-and-select switch, SMART Photonics O-band platform",
		category: "photonics",
		source: "other",
		attribution: "Reconstructed from Rombouts et al., J. Lightwave Technol. 2025 (CC BY 4.0)",
		details:
			"Hierarchical gdsfactory reconstruction from the die photograph (Fig. 2(a)) and the design values stated in Rombouts et al., J. Lightwave Technol. 43(7), 3141 (2025), doi:10.1109/jlt.2024.3521501 (source figure CC BY 4.0); waveguide routing, MMI and pad positions, text and marks and most SOA lengths measured on the photograph or estimated, edge couplers withheld",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=rombouts2024-inp-bs-switch",
		license: "derived reconstruction, educational use; source figure CC BY 4.0",
		url: `${EXAMPLES_BASE_URL}/rombouts2024-inp-bs-switch_layout_20261212.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/rombouts2024-inp-bs-switch_layout_20261212.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/rombouts2024-inp-bs-switch_layout_20261212.lyp`,
		fileSizeMB: 0.55,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/rombouts2024-inp-bs-switch.png`,
	},

	{
		id: "rombouts2025-inp-8x8-bs-switch",
		name: "O-band InP 8 x 8 SOA broadcast-and-select switch (reconstruction)",
		description:
			"InP 8 x 8 SOA broadcast-and-select switch: 48 drawn paths, 42 with a gate amplifier",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Rombouts et al., J. Lightwave Technol. 2025, Fig. 2 (figure (C) IEEE)",
		details:
			"Hierarchical gdsfactory reconstruction from the die photograph (Fig. 2) and the design values stated in Rombouts et al., J. Lightwave Technol. 43(22), 10079 (2025), doi:10.1109/jlt.2025.3608833 (source figure (C) 2025 IEEE). Drawn: 8 inputs, 8 outputs and every guide followed from input to output on the photograph; 48 of the 64 switch paths are connected, 42 of them with a gate amplifier (SOA), and the other 6 (4 to 2, 4 to 3, 5 to 1, 5 to 4, 6 to 2, 6 to 3) have none and cannot be switched off one by one. 46 gate SOAs (4 of them on no path), 8 booster SOAs, 98 1 x 2 MMI couplers (42 splitters, 56 combiners), 519 waveguide crossings (counted from the drawn guides, not stated in the paper), 59 bond pads and 54 leads; 1364 cells, 2095 components, 2628 connections. Stated: die size 4.6 x 4.0 mm, 60 um SOA spacing, gate SOAs 500 um long with some between 340 and 700 um. Measured on the photograph or estimated: guide routes and bend radii, SOA, MMI, pad and lead positions, the SOA lengths that differ from 500 um, lead and pad sizes, text. Scale: no scale bar; 4.0 um/px (3.90-4.03) from the stated die size and SOA spacing. Assumed: waveguide width (2 um), MMI output spacing and crossing shapes. Not drawn: couplers at the 16 facets, terminations of 26 guide ends on the die (16 unconnected combiner inputs, 2 splitter outputs, 8 stubs beside the 4 unconnected SOAs) and two pieces of lettering that cannot be read, all listed in the layout-vs-schematic manifest; and the ground contact, which is neither stated nor seen",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=rombouts2025-inp-8x8-bs-switch",
		license:
			"derived reconstruction, educational use; source figure (C) 2025 IEEE, all rights reserved (publisher PDF); open copy in the TU/e Research Portal listed as CC BY by OpenAlex",
		url: `${EXAMPLES_BASE_URL}/rombouts2025-inp-8x8-bs-switch_layout_20261215.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/rombouts2025-inp-8x8-bs-switch_layout_20261215.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/rombouts2025-inp-8x8-bs-switch_layout_20261215.lyp`,
		fileSizeMB: 2.28,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/rombouts2025-inp-8x8-bs-switch.png`,
	},

	{
		id: "stabile2016-inp-4x4-ring-switch",
		name: "InP 4 x 4 crosspoint switch matrix of third-order ring resonators (reconstruction)",
		description: "InP 4 x 4 crosspoint switch: 16 elements of three racetrack rings, 8 SOAs",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Stabile et al., IEEE Photon. Technol. Lett. 2016, Fig. 2 (figure (C) IEEE)",
		details:
			'Hierarchical gdsfactory reconstruction from the mask drawing (Fig. 2(a)), the element drawings (Fig. 1) and the design values stated in R. Stabile, P. DasMahapatra, K. A. Williams, "4 x 4 InP Switch Matrix With Electro-Optically Actuated Higher Order Micro-Ring Resonators", IEEE Photonics Technology Letters 28(24), 2874-2877 (2016), doi:10.1109/LPT.2016.2625746 (source figures (C) 2016 IEEE); made on a SMART Photonics multi-project wafer in the generic InP active-passive platform. SOA: semiconductor optical amplifier. Drawn: 16 switch elements on a 4 x 4 crosspoint grid, each three coupled racetrack rings (1305 um around, 450 um directional couplers, 20 um deep-etched whispering-gallery bends) with three electro-optic electrodes, 48 electrodes in all; 8 SOAs, one after each input and before each output; 16 PIN photodiodes (4 on monitor taps of the outputs, 4 at the through ports, 8 on the calibration circuits); the four calibration circuits of one racetrack ring each, read from enlarged crops; 72 pads with their tracks, the fan tracks fitted to the drawn ones; every lane connected from the input SOA through the elements to the output SOA; 162 cells, 345 components, 320 connections. Stated: 850 um column and 250 um row pitch, 4 x 4.6 mm generic cell, 450 um couplers of 2 um guides with 1.1 and 1.56 um gaps, 20 um bends, 500 um SOAs. Scale: no scale bar; 8.695 um/px (8.68-8.71) from the stated element pitches; the 4.6 mm cell width agrees; the photograph (Fig. 2(b)) is a consistency check only. Measured on the drawings: tapers, S-bends and bend walls of the rings, deep-etch windows, electrode extents, element, pad, SOA and photodiode positions, track width and routes. Estimated: the five electrode lanes beside column 4. Assumed (not stated): crossing arm length, tap gaps, SOA active width, photodiode bodies and contacts, pad openings, guide width outside the couplers (2 um). Not drawn: the facets of the eight ports, whose plan view is not resolved (guides drawn to the cell edge), and the cell label text, both listed in the layout-vs-schematic manifest',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=stabile2016-inp-4x4-ring-switch",
		license: "derived reconstruction, educational use; source figures (C) 2016 IEEE",
		url: `${EXAMPLES_BASE_URL}/stabile2016-inp-4x4-ring-switch_layout_20261218.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/stabile2016-inp-4x4-ring-switch_layout_20261218.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/stabile2016-inp-4x4-ring-switch_layout_20261218.lyp`,
		fileSizeMB: 0.46,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/stabile2016-inp-4x4-ring-switch.png`,
	},

	{
		id: "tanizawa2015-si-32x32-piloss-switch",
		name: "32 x 32 silicon switch, strictly non-blocking (reconstruction)",
		description:
			"1024 thermo-optic interferometer switches, 961 intersections, 2050 heaters with 2114 pads",
		category: "photonics",
		source: "other",
		attribution: "Reconstructed from Tanizawa et al., Optics Express 23(13), 17599 (2015)",
		details:
			'Hierarchical gdsfactory reconstruction from the die photograph (Fig. 1(a)), the close-up of the switches (Fig. 1(b)), the path matrix (Fig. 6(a)) and the text: 1024 switches in 32 rows and 32 columns, 961 intersections, 32 inputs, 32 outputs, 2050 heaters and 2114 pads. The close-up shows two rows of switches in parts of two columns. Every other cell repeats what is seen there, at the place measured on the die photograph: its pads, common bars and guides are visible there, its couplers, heaters and contacts are repeated, not seen in detail. Followed through the drawn connections, every input reaches every output through 32 switches, one of them driven, and the six paths printed in Fig. 6(a) use the switches given there and pass 31 intersections each, as stated. Paths along the upper or lower edge of the array pass 30 or 29, which follows from the stated total of 961 (the paper gives 31 for any path, p.5). Each heater has a pad of its own; the other ends share two common bars per column, each with one pad. Below the array lie a single test switch, which is drawn, and a test intersection that the photograph cuts: its lower part and the middle of the last guide are outside the photograph and not drawn. No edge coupler is described, so the guides run straight to the die edge. The gap of the intersections (430 nm, as in the couplers) and the bend radius in the fans (20 um, as in the switches) are assumed; the narrow part of the heaters is 6.3 um wide, measured on the close-up. The bright strip and marks at the upper edge are drawn as seen, their use is not stated. The fine texture between the guides is not resolved and is drawn as plain area. Source: K. Tanizawa et al., "Ultra-compact 32 x 32 strictly-non-blocking Si-wire optical switch with fan-out LGA interposer", Optics Express 23(13), 17599 (2015), https://doi.org/10.1364/OE.23.017599. Layout: 200 cells, 9575 components, 14496 connections. Platform: Silicon-on-insulator, 300 mm wafer, 430 x 220 nm waveguides (TM mode), 1.5 um oxide cladding, TiN heaters, aluminium wiring. Scale: 24.15 um/px. From the smallest pad distance (stated 0.18 mm) and the spacing of the guides at the die edges (250 um assumed); range 23.3-24.6. The stated die length gives 23.3 and the 100 um arrow of the close-up 21.7 um/px, 10 % less than the stated pad distance; the arrow is not used. Die: Part of the die on the photograph, which is cropped at the upper and lower edge. The paper states 11 x 25 mm2 (p.1, p.3); at the scale used the die is 25.9 mm long, 3.7 % more than stated',
		sourceUrl: "https://doi.org/10.1364/OE.23.017599",
		license:
			"derived reconstruction, educational use; source figures ©2015 Optical Society of America",
		url: `${EXAMPLES_BASE_URL}/tanizawa2015-si-32x32-piloss-switch_layout_20261224.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/tanizawa2015-si-32x32-piloss-switch_layout_20261224.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/tanizawa2015-si-32x32-piloss-switch_layout_20261224.lyp`,
		fileSizeMB: 1.4,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/tanizawa2015-si-32x32-piloss-switch.png`,
	},

	{
		id: "xu2026e-si-vector-opa",
		name: "Silicon vector optical phased array with four outputs (reconstruction)",
		description:
			"24 tunable ring filters, 16 thermo-optic phase shifters and four polarization-controlled outputs, 80 bond pads",
		category: "photonics",
		source: "other",
		attribution: "Reconstructed from Xu et al., OFC 2026, Fig. 1(b), and the stated dimensions",
		details:
			'Hierarchical gdsfactory reconstruction from the die picture (Fig. 1(b)), the circuit drawing (Fig. 1(a)) and the stated dimensions: input splitter-rotator, two splitter trees to 8 channels, 24 tunable ring filters, 16 phase shifters, 8 couplers of 2 x 2, 4 output splitter-rotators and 80 bond pads. The pads count out exactly: each of the 40 heaters has two pads of its own. The 80 leads follow the picture, except five short steps under the dashed boxes of the authors, which are inferred. Eight more heater lines, in the lower arm of each coupler stage, show a contact at each end and no lead; they are drawn that way, unconnected. The order of the channels and the six crossings between the filters and the phase shifters follow Fig. 1(a), the places of three crossings are estimates; the folds there are read on the picture, and in two of the eight rows their number is not settled. The paper says that all channels are extended to the same length; the drawn ones are 968 to 1050 um long in this part, and the real lengths are not known. Beside every ring the picture shows two dark patches of unknown use, drawn as plain areas. The measured dips (about 2 to 3 nm wide, over 30 dB deep) suggest a second way out of each ring, but none is resolved, so none is drawn. The gap of the rings is assumed and does not reproduce the measured width of the dips. Inferred: the number of runs and the pairing of the six folded guides with grating couplers along the long edges, which the paper does not mention. Assumed: the sizes of splitters, couplers, crossings, splitter-rotators, edge couplers and grating teeth, the ring radius (7.6 um, from the stated 12 nm free spectral range with a group index of 4.2; the outline of the rings is not resolved) and the guide width. The dummy fill is one periodic field; its pitch is an estimate near the limit of the picture and its square size is assumed. Source: X. Xu, H. Han, Y. Wang, F. Wei, K. Zhao, Q. Li, Y. Huang, Y. Yan, H. Cai, P. Hou and J. Sun, "Silicon Vector Optical Phased Array with Polarization Multiplexing and Wavelength Selectivity for 100 Gbps Free Space Coherent Optical Communication", Optical Fiber Communication Conference (OFC) 2026, paper M1H.5 (2026), https://doi.org/10.1364/ofc.2026.m1h.5. Layout: 202 cells, 351 components, 358 connections. Platform: Silicon-on-insulator with 220 nm silicon on 3 um of buried oxide, metal heaters above the guides, one level of leads and pads. Scale: 6.535 um/px. From the stated 254 um spacing of the four outputs (38.85 px). The rows of phase shifters (127 um, inferred) and the columns of ring filters (500 um, assumed) agree; range 6.50-6.57. Die: Outer edges of the die on Fig. 1(b), 764 x 318 px, at the used scale. The paper states no die size',
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=xu2026e-si-vector-opa",
		license:
			"derived reconstruction, educational use; source figure ©2026 The Author(s), Optica Publishing Group 2026",
		url: `${EXAMPLES_BASE_URL}/xu2026e-si-vector-opa_layout_20261226.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/xu2026e-si-vector-opa_layout_20261226.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/xu2026e-si-vector-opa_layout_20261226.lyp`,
		fileSizeMB: 0.6,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/xu2026e-si-vector-opa.png`,
	},

	{
		id: "yao2026a-sin-4ch-7bit-delay-line",
		name: "4-channel 7-bit silicon nitride tunable delay line (reconstruction)",
		description:
			"Four channels, 32 thermo-optic switches and 32 delay spirals, with on-chip test structures",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Yao et al., Asia Communications and Photonics Conference (ACP) 2026",
		details:
			'Hierarchical gdsfactory reconstruction from the die picture (Fig. 2(g)), the close-ups of a switch, a spiral and the edge couplers (Fig. 2(a)-(c)), the architecture (Fig. 1(a)) and the text: 4 channels, each with 8 switches and 7 delay stages of 1 to 64 units in 8 spirals, 1.55 m of delay guide per channel. Guides, spirals, leads and pads are measured on the die picture; all 64 heater ends of the 32 switches reach one of the 51 pads, 13 of which serve two channels. The turns of the longer spirals are inferred: whole numbers that give the 1:2:4 lengths with a group index of 1.967, which is derived, not stated in the paper; it is a fitted value, a mode estimate gives about 2.0, so the real spirals may be 3 to 5 percent shorter. Contacts between heaters and metal are inferred (leads cross heaters without a connection). Assumed: port and pad distances behind the scale, gaps below the resolution of the picture, the pitch of the long line fields at the lower edge, the heater width at the rings, the phase of the grid of dummy squares. The test structures beside the delay lines are drawn as seen; the paper does not say what most of them are for. Four guides run along the lower edge to the four large line fields; which guide feeds which field is inferred. The eight smaller fields are long test guides folded many times between two grating couplers, as far as the picture shows; their far ends are not resolved. Not drawn: two small signs at the lower left and the joins at the far ends of the long lines. Source: Y. Yao, Z. Wang, R. Ma, Z. Yu, Y. Xie and D. Dai, "Ultra-Low-Loss Silicon Nitride Tunable Photonic Delay Line with Nanosecond-Scale Delay", Asia Communications and Photonics Conference (ACP) 2026, https://doi.org/10.1109/ACP70761.2026.11823155. Layout: 628 cells, 933 components, 783 connections. Platform: 400 nm silicon nitride, 3 um wide spirals, 1 um single-mode guides, thermo-optic switches, one metal level. Scale: 4.78 um/px. No scale bar. The ports repeat every 53.2 px (254 um if that is twice the usual 127 um fibre pitch: 4.77), the pads every 31.5 px (150 um assumed: 4.76-4.77), and the stated 290 um radius at the spiral junction is 60.4 px (4.80); range 4.74-4.84. Die: Edges of the die on the picture at the scale used; the paper does not state a die size. The right edge is chipped (2 px, 10 um), the true one lies further out',
		sourceUrl: "https://doi.org/10.1109/ACP70761.2026.11823155",
		license: "derived reconstruction, educational use; source figure ©2026 IEEE",
		url: `${EXAMPLES_BASE_URL}/yao2026a-sin-4ch-7bit-delay-line_layout_20261225.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/yao2026a-sin-4ch-7bit-delay-line_layout_20261225.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/yao2026a-sin-4ch-7bit-delay-line_layout_20261225.lyp`,
		fileSizeMB: 8.3,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/yao2026a-sin-4ch-7bit-delay-line.png`,
	},

	{
		id: "ye2023a-sin-si-64ch-opa",
		name: "64-channel SiN-Si optical phased array (reconstruction)",
		description:
			"64 channels, 63 splitters, thermo-optic phase shifters and dual-layer grating antennas, 80 bond pads",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from Ye et al., Opt. Express 2023, Fig. 7(a), and the stated dimensions",
		details:
			'Hierarchical gdsfactory reconstruction from the die picture (Fig. 7(a)), the close-ups of the antennas, phase shifters and layer couplers (Fig. 7(c) to (e)) and the stated dimensions: fiber coupler, 63 splitters in 6 levels, 64 channels with a layer coupler, a phase shifter, a second layer coupler and a grating, 80 bond pads and two ground fields. The pads count out exactly: each heater has a pad of its own, and the other heater ends share the two ground fields with 8 pads each. Inferred: the way of the silicon guides under the ground metal, from the heaters to the antenna rows, and six close pairs of antennas that the picture does not resolve; four of these lines are clearly brighter than single ones, the places of the other two are assumed, since other lines are as bright. The antenna rows follow the picture, because the pitches plotted in the paper add up to 2.52 mm and not to the stated 2 mm. Assumed: the places of the splitter outputs, the length of the gratings, and the teeth of the couplers at the 18 test guides. Not drawn: small devices in the test guides, which the picture does not resolve and the paper does not mention. Source: M. Ye, Y. Chen, J. Li, Y. Deng, J. Chen, W. Zhang, Y. Li, K. Hu, C. Xu, L. Liu and Y. Yu, "Large steering range and low-loss integrated optical phased array with SiN-Si dual-layer non-uniform antenna", Optics Express 31(26), 44564 (2023), https://doi.org/10.1364/OE.507381. Layout: 423 cells, 842 components, 882 connections. Platform: Silicon-on-insulator with 220 nm silicon and a 400 nm SiN layer 250 nm above it, TiN heaters on the silicon guides with etched trenches beside them, one metal level. Scale: 3.904 um/px. From the stated 2 mm width of the antenna array (512.7 px). The guides at the left edge (250 um apart, assumed), the rows of leads (20 um, assumed) and the stated heater length agree; range 3.84-3.93. Die: Left, top and bottom are the outer edges of the blue bands on the picture; at the right the published picture ends and the die may go on. The paper states no die size',
		sourceUrl: "https://doi.org/10.1364/OE.507381",
		license:
			"derived reconstruction, educational use; source figure ©2023 Optica Publishing Group under the terms of the Optica Open Access Publishing Agreement",
		url: `${EXAMPLES_BASE_URL}/ye2023a-sin-si-64ch-opa_layout_20261225.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/ye2023a-sin-si-64ch-opa_layout_20261225.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/ye2023a-sin-si-64ch-opa_layout_20261225.lyp`,
		fileSizeMB: 0.81,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/ye2023a-sin-si-64ch-opa.png`,
	},

	{
		id: "yu2013-si-awgr-8x8-switch",
		name: "Silicon 8 x 8 AWG router and ring-resonator optical switch (reconstruction)",
		description:
			"8 x 8 switch: arrayed waveguide grating router, 64 rings, 32 photodetectors, 138 pads",
		category: "photonics",
		source: "other",
		attribution:
			"Reconstructed from the printed mask layout, Yu et al., Opt. Express 2013, Fig. 5(a)",
		details:
			"Hierarchical gdsfactory reconstruction from the printed mask layout (Fig. 5(a), waveguide and metal layers), its close-ups (Fig. 5(b)-(c)), the ring and photodetector library cells (Fig. 7) and the values stated in Yu et al. 2013: 8 inputs with four all-pass rings each, two star couplers and 56 grating arms at a constant length step, 8 outputs with four add-drop rings each, 32 drop guides to 32 photodetectors, all contact leads, straps and 138 pads, every guide and lead traced end to end. Outputs are numbered as in the paper, from the left along the bottom facet; output 1 is the bottom ring row. Guide width, ring gaps, taper tips and the star-coupler port tapers assumed; the germanium boxes follow an outline of Fig. 5(c) that the paper does not name. The last vertical of the guide of output 8 and the right part of the right pad column lie beyond the cut-off edge of the figure and are extrapolated from their neighbours; the first gap between the output rings and the last vertical of the guide of input 8, displaced by lost pixel columns in the figure, are drawn on the regular pitch. Not drawn, not on the printed layers: ring junction doping, contact cuts, implants, the second metal level and the deep trench. Also not drawn, because they appear only on the photograph (Fig. 5(d)) and the paper states neither their layer nor their function: two pads and a bright bar between the two ring arrays at its top edge with their thin leads, the outline around the grating, and lines along the top, right and bottom edges. Source: R. Yu, S. Cheung, Y. Li, K. Okamoto, R. Proietti, Y. Yin and S. J. B. Yoo, \"A scalable silicon photonic chip-scale optical switch for high performance computing systems\", Opt. Express 21(26), 32655-32667 (2013), doi:10.1364/OE.21.032655. Layout: 243 cells, 582 components, 690 connections. Platform: 220 nm silicon-on-insulator with 2 um buried oxide, germanium photodetectors, two metal levels; silicon ring modulators, 200 GHz arrayed waveguide grating router, nanotaper edge couplers. Scale: 0.949 um/px. From the stated 30 um ring radius over the 64 rings (0.948 um/px); the ring pitch and the photodetector pad pitch read on the grids of the paper's close-ups, whose spacing follows from the same radius, agree (0.950 and 0.949 um/px); range 0.945-0.954. The drawn grating then has 199 GHz channel spacing (with a slab index of 2.83, typical for this silicon, assumed) against the stated 200 GHz. The 0.5 mm bar printed on the figure would give 0.764 um/px and contradicts the ring radius, both grids, the stated chip size and the grating's free spectral range, so it is not used. Die: Extent of the printed mask layout, not a die outline (none is printed). The paper states a total device area of approximately 1.2 mm by 2.4 mm (p.7); as drawn the ring, grating and coupler part is 2.35 mm by 1.18 mm and the photodetector column reaches 0.5 mm above it",
		sourceUrl: "https://outside5sigma.com/photonics-atlas/chips?id=yu2013-si-awgr-8x8-switch",
		license: "derived reconstruction, educational use; source figure (C) 2013 OSA",
		url: `${EXAMPLES_BASE_URL}/yu2013-si-awgr-8x8-switch_layout_20261220.gds`,
		lvsUrl: `${EXAMPLES_BASE_URL}/yu2013-si-awgr-8x8-switch_layout_20261220.lvs.json`,
		lypUrl: `${EXAMPLES_BASE_URL}/yu2013-si-awgr-8x8-switch_layout_20261220.lyp`,
		fileSizeMB: 1.34,
		isCompressed: false,
		folder: "photonics/reconstructions",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/yu2013-si-awgr-8x8-switch.png`,
	},

	// ============================================
	// DIGITAL EXAMPLES (from TinyTapeout)
	// ============================================
	{
		id: "tt02-fpga",
		name: "FPGA on Chip",
		description: "Tiny FPGA in silicon - TinyTapeout 02",
		category: "digital",
		source: "tinytapeout",
		attribution: "gatecat / TinyTapeout",
		sourceUrl: "https://github.com/TinyTapeout/tinytapeout-02",
		license: "Apache-2.0",
		url: "https://raw.githubusercontent.com/TinyTapeout/tinytapeout-02/tt02/gds/gatecat_fpga_top.gds.gz",
		fileSizeMB: 0.7,
		isCompressed: true,
		folder: "digital/tinytapeout",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/tt02-fpga.png`,
	},
	{
		id: "tt02-riscv",
		name: "RISC-V SERV Core",
		description: "Minimal RISC-V CPU - TinyTapeout 02",
		category: "digital",
		source: "tinytapeout",
		attribution: "gregdavill / TinyTapeout",
		sourceUrl: "https://github.com/TinyTapeout/tinytapeout-02",
		license: "Apache-2.0",
		url: "https://raw.githubusercontent.com/TinyTapeout/tinytapeout-02/tt02/gds/gregdavill_serv_top.gds.gz",
		fileSizeMB: 0.55,
		isCompressed: true,
		folder: "digital/tinytapeout",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/tt02-riscv.png`,
	},
	{
		id: "tt02-clock",
		name: "Digital Clock",
		description: "Clock display driver - TinyTapeout 02",
		category: "digital",
		source: "tinytapeout",
		attribution: "gregdavill / TinyTapeout",
		sourceUrl: "https://github.com/TinyTapeout/tinytapeout-02",
		license: "Apache-2.0",
		url: "https://raw.githubusercontent.com/TinyTapeout/tinytapeout-02/tt02/gds/gregdavill_clock_top.gds.gz",
		fileSizeMB: 0.3,
		isCompressed: true,
		folder: "digital/tinytapeout",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/tt02-clock.png`,
	},

	// ============================================
	// ASIC EXAMPLES (from Symbiotic EDA)
	// ============================================
	{
		id: "asicone-sg13g2",
		name: "ASICONE SG13G2 (cell)",
		description: "Standard cells for IHP SG13G2 process",
		category: "digital",
		source: "symbioticeda",
		attribution: "Ckristian Duran / Symbiotic EDA",
		sourceUrl: "https://gitlab.symbioticeda.com/ckdur.iso/asicone_sg13g2",
		license: "GPL-3.0",
		url: "https://huggingface.co/datasets/jwt625/gdsii/resolve/main/sg13g2.gds",
		fileSizeMB: 1.5,
		isCompressed: false,
		folder: "digital/ihp",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/asicone-sg13g2.png`,
	},

	// ============================================
	// DEMO / OTHER EXAMPLES
	// ============================================
	{
		id: "superconducting-antennas",
		name: "Superconducting Dipole Antennas",
		description: "Antenna array photomask layout",
		category: "demo",
		source: "other",
		attribution: "Wentao Jiang",
		sourceUrl: "https://huggingface.co/datasets/jwt625/gdsii",
		license: "MIT",
		url: `${EXAMPLES_BASE_URL}/NTNAR04B_100nm_20210714.gds`,
		fileSizeMB: 0.45,
		isCompressed: false,
		folder: "demo",
		previewOverviewUrl: `${PREVIEWS_BASE_URL}/superconducting-antennas.png`,
	},
];

/**
 * Get examples filtered by category
 */
export function getExamplesByCategory(category: Example["category"]): Example[] {
	return EXAMPLES.filter((e) => e.category === category);
}

/**
 * Get an example by ID
 */
export function getExampleById(id: string): Example | undefined {
	return EXAMPLES.find((e) => e.id === id);
}
