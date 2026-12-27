export type KpAlignment = "justify" | "ragged";

export type KpGlueOrder = 0 | 1 | 2 | 3;

export type KpFitness = 0 | 1 | 2 | 3;

export interface KpItemOptions {
  readonly hyphenPenalty?: number;
  readonly explicitHyphenPenalty?: number;
}

export interface KpUnit {
  readonly text: string;
  readonly from: number;
  readonly to: number;
  readonly width: number;
  readonly fontSize: number;
  readonly font?: string;
  readonly letterSpacing?: number;
  readonly cjk: boolean;
  readonly whiteSpace: boolean;
  readonly styleKey: string;
  readonly atomic?: boolean;
  readonly forcedBreak?: boolean;
  readonly element?: HTMLElement | SVGElement;
}

export interface KpBoxItem {
  readonly kind: "box";
  readonly from: number;
  readonly to: number;
  readonly width: number;
  readonly stretch: number;
  readonly shrink: number;
  readonly whiteSpace: false;
  readonly cjk: boolean;
  readonly fontSize: number;
  readonly compress?: "left" | "right";
  readonly hangRight?: number;
  readonly atomic?: boolean;
  readonly element?: HTMLElement | SVGElement;
}

export interface KpGlueItem {
  readonly kind: "glue";
  readonly from: number;
  readonly to: number;
  readonly width: number;
  readonly stretch: number;
  readonly shrink: number;
  readonly stretchOrder?: KpGlueOrder;
  readonly shrinkOrder?: KpGlueOrder;
  readonly penalty: number;
  readonly whiteSpace: boolean;
  readonly cjk: boolean;
  readonly fontSize: number;
  readonly afterBox?: number;
}

export interface KpPenaltyItem {
  readonly kind: "penalty";
  readonly from: number;
  readonly to: number;
  readonly penalty: number;
  readonly flagged: boolean;
  readonly explicit: boolean;
  readonly fontSize: number;
}

export interface KpDiscretionaryItem {
  readonly kind: "discretionary";
  readonly from: number;
  readonly to: number;
  readonly width: number;
  readonly postWidth: number;
  readonly penalty: number;
  readonly preText: string;
  readonly postText: string;
  readonly flagged: boolean;
  readonly hyphenation: boolean;
  readonly fontSize: number;
}

export type KpItem =
  | KpBoxItem
  | KpGlueItem
  | KpPenaltyItem
  | KpDiscretionaryItem;

export interface KpLine {
  readonly start: number;
  readonly end: number;
  readonly breakItem: number;
  readonly width: number;
  readonly naturalWidth: number;
  readonly ratio: number;
  readonly final: boolean;
  readonly adjustments: ReadonlyMap<number, number>;
  readonly breakKind?: "end" | "glue" | "penalty" | "discretionary";
  readonly penalty?: number;
  readonly preText?: string;
  readonly preWidth?: number;
  readonly postWidth?: number;
  readonly explicitBreak?: boolean;
  readonly overfull?: boolean;
}

export interface KpPlan {
  readonly items: readonly KpItem[];
  readonly lines: readonly KpLine[];
  readonly alignment: KpAlignment;
  readonly contentWidth: number;
  readonly firstIndent: number;
}

export interface KpSolveOptions {
  readonly tolerance?: number;
  readonly pretolerance?: number;
  readonly fallbackTolerance?: number;
  readonly emergencyStretch?: number;
  readonly hyphenate?: boolean;
  readonly linePenalty?: number;
  readonly adjacentFitnessDemerits?: number;
  readonly doubleHyphenDemerits?: number;
  readonly finalHyphenDemerits?: number;
  readonly shortFinalLineDemerits?: number;
  readonly looseness?: number;
  readonly allowOverfull?: boolean;
  readonly lineWidths?: readonly number[];
  readonly maxItems?: number;
  readonly maxCandidates?: number;
  readonly maxActive?: number;
}
