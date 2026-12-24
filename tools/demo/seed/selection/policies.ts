import type { World } from '../world.ts'

// Who reviews what in the selection, step by step.

const oneStage = (
  id: string,
  label: string,
  nodeTypeId: string,
  roleId: string,
  quorum: 'any' | 'all' = 'any',
) => ({
  id,
  label,
  selector: { kind: 'roleAt', nodeTypeId, roleIds: [roleId] },
  quorum: { type: quorum },
})

export const policiesOf = (world: World, majorReviewer: string) => {
  const policy = (withMajors: boolean) => ({
    normal: {
      stages: [
        ...(withMajors
          ? [oneStage('majors', '专业负责人初审', world.types.major, majorReviewer)]
          : []),
        oneStage('counsellor', '辅导员审核', world.types.grade, world.roles.counsellor),
      ],
    },
    escalation: {
      stages: [oneStage('lead', '学院推免工作组', world.types.college, world.roles.manager)],
    },
  })
  // The conduct form is checked by one of the class's two leads, who are
  // students themselves. Whatever goes over it again - a doubt passed up,
  // an appeal, or a re-examination a counsellor or the lead opens, which
  // starts at the escalation route's first step - comes first to those two
  // leads sitting together, then to a counsellor, then to the working
  // group, which concludes. A staff re-examination of a classmate's form
  // therefore goes to students first; whether students should sit on
  // these forms at all waits on the owner (docs/notes/demo-data.md).
  const conductPolicy = {
    normal: {
      stages: [oneStage('class', '班级综测负责人审核', world.types.class, world.roles.classLead)],
    },
    escalation: {
      stages: [
        oneStage(
          'class-panel',
          '班级综测小组评议',
          world.types.class,
          world.roles.classLead,
          'all',
        ),
        oneStage('counsellor', '辅导员复核', world.types.grade, world.roles.counsellor),
        oneStage('lead', '学院推免工作组', world.types.college, world.roles.manager),
      ],
    },
  }

  return { policy, conductPolicy }
}

export type SelectionPolicies = ReturnType<typeof policiesOf>
