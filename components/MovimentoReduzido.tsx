"use client";

import type { ReactNode } from "react";
import { MotionConfig } from "motion/react";

/**
 * Quem liga "Reduzir movimento" no celular ou no computador deixa de ver as
 * animações de deslocamento e escala do `motion` no app inteiro (opacidade e
 * cor continuam, que não causam enjoo). As transições em CSS ficam com a
 * regra de `prefers-reduced-motion` em `app/globals.css`.
 */
export function MovimentoReduzido({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
