package com.cminvoice.app;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import androidx.activity.EdgeToEdge;
import androidx.appcompat.app.ActionBar;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  protected void onCreate(Bundle savedInstanceState) {
    getWindow().requestFeature(Window.FEATURE_NO_TITLE);
    EdgeToEdge.enable(this);
    super.onCreate(savedInstanceState);

    ActionBar actionBar = getSupportActionBar();
    if (actionBar != null) {
      actionBar.hide();
    }

    View actionBarContainer = findViewById(androidx.appcompat.R.id.action_bar_container);
    if (actionBarContainer != null) {
      actionBarContainer.setVisibility(View.GONE);
      ViewGroup.LayoutParams lp = actionBarContainer.getLayoutParams();
      if (lp != null) {
        lp.height = 0;
        actionBarContainer.setLayoutParams(lp);
      }
    }

    View decorView = getWindow().getDecorView();
    if (decorView instanceof ViewGroup) {
      collapseActionBarViews((ViewGroup) decorView);
    }

    View contentView = findViewById(android.R.id.content);
    if (contentView != null) {
      contentView.setBackgroundColor(Color.parseColor("#070B14"));
      ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, insets) -> {
        Insets bars = insets.getInsets(
          WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.navigationBars()
        );
        v.setPadding(bars.left, 0, bars.right, bars.bottom);
        return insets;
      });
    }
  }

  private void collapseActionBarViews(ViewGroup group) {
    for (int i = 0; i < group.getChildCount(); i++) {
      View child = group.getChildAt(i);
      String name = child.getClass().getName();
      if (name.contains("ActionBarContainer") || name.contains("ActionBarContextView")) {
        child.setVisibility(View.GONE);
        ViewGroup.LayoutParams lp = child.getLayoutParams();
        if (lp != null) {
          lp.height = 0;
          child.setLayoutParams(lp);
        }
      } else if (child instanceof ViewGroup) {
        collapseActionBarViews((ViewGroup) child);
      }
    }
  }
}
