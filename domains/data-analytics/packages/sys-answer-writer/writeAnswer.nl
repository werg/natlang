---
description: Write the final answer to answer.txt and verify the write.
args:
  answerPath: string
  answerContent: string
returns: "{ verified: boolean; path: string }"
---
Write the final answer to "answerPath" (e.g. via python open().write() or heredoc).
Then read "answerPath" back and confirm the content matches the computed answer.
Return { verified: true, path: "answerPath" } if the write and read-back succeed.
Do NOT write report.json or any other auxiliary file.