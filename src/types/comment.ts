
export interface Comment {
  id: string;
  text: string;
  author: {
    id: string;
    name: string;
    avatar?: string;
  };
  createdAt: Date;
  /** Total reactions (any emoji). Rows of comment_likes. */
  likes: number;
  /** The viewer has reacted (any emoji). */
  isLiked: boolean;
  /** Reactions grouped by emoji, in first-used order (Trello #96). */
  reactions?: { emoji: string; count: number }[];
  /** The viewer's own reaction, if any. */
  myReaction?: string | null;
  /** First names tagged in the text ("@name"), for highlighting (Trello #87). */
  mentions?: string[];
  replies: Comment[];
  isOwn: boolean;
  isPending?: boolean; // Add this flag to show comments that haven't been sent to server
}

// Add the missing PostAction type
export interface PostAction {
  icon: React.ReactElement;
  label: string;
  labelText: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}
