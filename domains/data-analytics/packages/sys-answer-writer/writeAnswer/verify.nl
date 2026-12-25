---
description: Verify the answer file was written correctly.
args:
  answerPath: string
  expectedContent: string
returns: "{ verified: boolean; path: string }"
---
Read "answerPath" back and confirm the content matches the expected answer.
Return { verified: true, path: "answerPath" } if it matches, otherwise { verified: false, path: "answerPath" }.