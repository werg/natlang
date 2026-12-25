---
description: Write the final answer to the answer file.
args:
  answerPath: string
  answerContent: string
returns: "{ written: boolean; path: string }"
---
Write the answer content to "answerPath" using a heredoc or python open().write().
Return { written: true, path: "answerPath" }.