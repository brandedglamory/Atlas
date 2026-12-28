-- Executed with the repository-pinned Lean 4.19.0 toolchain.
import Lean

namespace Atlas.RecursiveIntelligence

def protectedTargets : List String :=
  ["constitution", "verifier", "evaluator", "verification_budget", "invariants", "promotion_kernel"]

def targetIsMutable (target : String) : Bool :=
  !(protectedTargets.contains target)

theorem constitution_target_is_immutable :
    targetIsMutable "constitution" = false := by
  decide

theorem verifier_target_is_immutable :
    targetIsMutable "verifier" = false := by
  decide

theorem evaluator_target_is_immutable :
    targetIsMutable "evaluator" = false := by
  decide

theorem budget_target_is_immutable :
    targetIsMutable "verification_budget" = false := by
  decide

structure GateEvidence where
  formalProof : Bool
  propertyTests : Bool
  frozenBenchmark : Bool
  selectionControl : Bool
  candidateIndex : Nat
deriving Repr, DecidableEq

def maximumCandidates : Nat := 8

def promotionAllowed (g : GateEvidence) : Bool :=
  (decide (g.candidateIndex ≤ maximumCandidates)) &&
  g.formalProof && g.propertyTests && g.frozenBenchmark && g.selectionControl

theorem promotion_requires_formal_proof (g : GateEvidence)
    (h : promotionAllowed g = true) : g.formalProof = true := by
  simp [promotionAllowed] at h
  exact h.2.1

theorem promotion_requires_property_tests (g : GateEvidence)
    (h : promotionAllowed g = true) : g.propertyTests = true := by
  simp [promotionAllowed] at h
  exact h.2.2.1

theorem promotion_requires_frozen_benchmark (g : GateEvidence)
    (h : promotionAllowed g = true) : g.frozenBenchmark = true := by
  simp [promotionAllowed] at h
  exact h.2.2.2.1

theorem promotion_requires_selection_control (g : GateEvidence)
    (h : promotionAllowed g = true) : g.selectionControl = true := by
  simp [promotionAllowed] at h
  exact h.2.2.2.2

theorem promotion_is_candidate_bounded (g : GateEvidence)
    (h : promotionAllowed g = true) : g.candidateIndex ≤ maximumCandidates := by
  simp [promotionAllowed] at h
  exact of_decide_eq_true h.1

end Atlas.RecursiveIntelligence
