package com.cminvoice.app;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  protected void onCreate(Bundle savedInstanceState) {
    EdgeToEdge.enable(this);
    super.onCreate(savedInstanceState);

    View contentView = findViewById(android.R.id.content);
    if (contentView != null) {
      contentView.setBackgroundColor(Color.parseColor("#070B14"));
      contentView.setPadding(0, 0, 0, 0);
    }
  }
}
