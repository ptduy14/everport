import * as vscode from 'vscode';
import type { TunnelStatus } from '@everport/core';
import { errorText } from './ui-text.js';
import { isGroup, membersOf, rootNodes, toGroupItem, toItem, type BusyVerb, type TreeNode } from './view-model.js';

export class TunnelsProvider implements vscode.TreeDataProvider<TreeNode> {
  private data: TunnelStatus[] = [];
  private busy = new Map<string, BusyVerb>();
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  setData(ts: TunnelStatus[], busy: ReadonlyMap<string, BusyVerb> = new Map()): void {
    this.data = ts;
    this.busy = new Map(busy);
    this.changed.fire();
  }

  getTreeItem(node: TreeNode): vscode.TreeItem {
    const m = isGroup(node) ? toGroupItem(node.name, this.data) : toItem(node, this.busy.get(node.id), errorText);
    const item = new vscode.TreeItem(
      m.label,
      isGroup(node) ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None,
    );
    item.id = m.id;
    item.description = m.description;
    item.iconPath = new vscode.ThemeIcon(m.icon.id, m.icon.color ? new vscode.ThemeColor(m.icon.color) : undefined);
    const tip = new vscode.MarkdownString(m.tooltip, true);
    tip.supportThemeIcons = true;
    item.tooltip = tip;
    item.contextValue = m.contextValue;
    return item;
  }

  getChildren(parent?: TreeNode): TreeNode[] {
    if (!parent) return rootNodes(this.data);
    return isGroup(parent) ? membersOf(this.data, parent.name) : [];
  }
}
